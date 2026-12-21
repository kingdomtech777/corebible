// CoreBible renderer: fetch, verify, decode, then render. Nothing is displayed
// until every hash checks out.

import { decodeBook } from "../codec/book.mjs";
import { decodeDictionary, prepareDictionary } from "../codec/dict.mjs";
import { decodePrior } from "../codec/prior.mjs";
import { bookLeafPreimage, manifestPreimage } from "../codec/merkle.mjs";
import {
  bytesToHex,
  canonicalJson,
  predictedJoin,
  renderTokens,
  utf8,
} from "../codec/util.mjs";

const $ = (id) => document.getElementById(id);
const statusEl = $("status");
const readerEl = $("reader");
const hashesEl = $("hashes");
const bookEl = $("book");
const editionEl = $("edition");
const initialBase = (
  new URLSearchParams(location.search).get("base")
  ?? document.querySelector('meta[name="corebible-base"]')?.content
  ?? "/dist"
).replace(/\/+$/, "");
const chapterEl = $("chapter");
const copyLinkEl = $("copy-link");
const prevChapterEl = $("prev-chapter");
const nextChapterEl = $("next-chapter");
const chapterHeadingEl = $("chapter-heading");

const state = {
  base: initialBase,
  edition: "bsb",
  editionLabel: "Berean Standard Bible",
  editions: [],
  manifest: null,
  dictionary: null,
  prior: null,
  release: null,
  annotations: null,
  decoded: null,
  entry: null,
  cache: new Map(),
  target: null,
};

async function sha256(bytes) {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return new Uint8Array(digest);
}

async function sha256Hex(bytes) {
  return bytesToHex(await sha256(bytes));
}

async function fetchBytes(url) {
  const res = await fetch(url, { cache: "no-cache" });
  if (!res.ok) throw new Error(`fetch ${url}: HTTP ${res.status}`);
  return new Uint8Array(await res.arrayBuffer());
}

async function gunzip(bytes) {
  if (typeof DecompressionStream !== "function") {
    throw new Error("this browser does not support DecompressionStream");
  }
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

function setStatus(kind, text) {
  statusEl.className = `status status-${kind}`;
  statusEl.textContent = text;
}

function showError(err) {
  console.error(err);
  setStatus("bad", "Verification failed — nothing rendered");
  const p = document.createElement("p");
  p.className = "error";
  p.textContent = `CoreBible refused to render: ${err.message}`;
  readerEl.replaceChildren(p);
}

async function loadManifest() {
  const bytes = await fetchBytes(`${state.base}/manifest.json`);
  const manifest = JSON.parse(new TextDecoder().decode(bytes));
  const withoutRoot = { ...manifest };
  delete withoutRoot.root;
  const computed = await sha256Hex(manifestPreimage(withoutRoot, canonicalJson));
  if (computed !== manifest.root) {
    throw new Error(`manifest root mismatch (${computed})`);
  }
  return manifest;
}

async function loadDictionary(manifest) {
  const packed = await fetchBytes(`${state.base}/dictionary.cbd.gz`);
  if (await sha256Hex(packed) !== manifest.dictionary.artifact) {
    throw new Error("dictionary artifact hash mismatch");
  }
  const raw = await gunzip(packed);
  if (await sha256Hex(raw) !== manifest.dictionary.sha256) {
    throw new Error("dictionary plaintext hash mismatch");
  }
  const { tokens, counts } = decodeDictionary(raw);
  if (tokens.length !== manifest.dictionary.count) {
    throw new Error("dictionary count mismatch");
  }
  return prepareDictionary(tokens, counts);
}

async function loadAnnotations(usfm, manifest) {
  const layer = manifest.layers?.[usfm];
  if (!layer) return null;
  const packed = await fetchBytes(`${state.base}/layers/${usfm}.annotations.json.gz`);
  if (await sha256Hex(packed) !== layer.artifact) {
    throw new Error(`${usfm}: annotation artifact hash mismatch`);
  }
  const raw = await gunzip(packed);
  if (await sha256Hex(raw) !== layer.sha256) {
    throw new Error(`${usfm}: annotation plaintext hash mismatch`);
  }
  const parsed = JSON.parse(new TextDecoder().decode(raw));
  const byRef = new Map();
  for (const record of parsed.records) byRef.set(`${record.c}:${record.v}`, record);
  return { layer, byRef };
}

function base64Bytes(text) {
  const binary = atob(text);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}

async function loadRelease(manifest) {
  let bytes;
  try {
    bytes = await fetchBytes(`${state.base}/release.json`);
  } catch {
    return null; // unsigned development build
  }
  const release = JSON.parse(new TextDecoder().decode(bytes));
  if (release.spec !== "corebible/release/1" || release.algorithm !== "ECDSA-P256-SHA256") {
    throw new Error("unsupported release format");
  }
  const d = release.descriptor;
  if (d.manifestRoot !== manifest.root) throw new Error("release manifest root mismatch");
  if (d.textRoot !== manifest.canonical.textRoot) throw new Error("release textRoot mismatch");
  const rendererRoot = await sha256Hex(utf8(canonicalJson(manifest.renderer)));
  if (d.rendererRoot !== rendererRoot) throw new Error("release renderer root mismatch");

  const keyBytes = base64Bytes(release.publicKey);
  const key = await crypto.subtle.importKey(
    "spki", keyBytes, { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"],
  );
  const ok = await crypto.subtle.verify(
    { name: "ECDSA", hash: "SHA-256" },
    key,
    base64Bytes(release.signature),
    utf8(canonicalJson(d)),
  );
  if (!ok) throw new Error("release signature invalid");
  const fingerprint = await sha256Hex(keyBytes);
  if (d.keyId !== fingerprint) throw new Error("release key fingerprint mismatch");
  return { ...release, fingerprint };
}

async function loadPrior(manifest) {
  if (!manifest.prior) return null;
  const packed = await fetchBytes(`${state.base}/prior.cbp.gz`);
  if (await sha256Hex(packed) !== manifest.prior.artifact) {
    throw new Error("prior artifact hash mismatch");
  }
  const raw = await gunzip(packed);
  if (await sha256Hex(raw) !== manifest.prior.sha256) {
    throw new Error("prior plaintext hash mismatch");
  }
  const parsed = decodePrior(raw);
  return { hash: new Uint8Array(await sha256(raw)), maps: parsed.maps, layer: manifest.prior };
}

async function loadBook(usfm, manifest, dictionary, prior) {
  const entry = manifest.books.find((b) => b.usfm === usfm);
  if (!entry || !entry.artifact) throw new Error(`book ${usfm} is not published`);
  const shard = await fetchBytes(`${state.base}/books/${usfm}.cbb`);
  if (await sha256Hex(shard) !== entry.artifact) {
    throw new Error(`${usfm}: shard artifact hash mismatch`);
  }
  const decoded = decodeBook(shard, dictionary, entry.structure, entry.omitted ?? [], prior);
  const leaf = await sha256Hex(bookLeafPreimage(usfm, decoded.canonicalBytes));
  if (leaf !== entry.sha256) throw new Error(`${usfm}: decoded leaf hash mismatch`);
  if (bytesToHex(decoded.canonicalHash) !== entry.sha256) {
    throw new Error(`${usfm}: header leaf hash mismatch`);
  }
  return { decoded, entry, shardBytes: shard.length };
}

function parseStrong(lemma, morph, phrase, zero) {
  const strongs = lemma.split(/\s+/).filter((x) => x.startsWith("strong:")).map((x) => x.slice(7));
  const original = lemma.split(/\s+/).filter((x) => x.startsWith("lemma.TR:")).map((x) => x.slice(9));
  const morphs = morph.split(/\s+/).filter(Boolean)
    .map((x) => x.replace(/^robinson:/, "").replace(/^strongMorph:/, ""));
  const number = strongs.join(" ") || "Strong’s";
  const titleParts = [number];
  if (original.length) titleParts.push(original.join(" "));
  if (morphs.length) titleParts.push(morphs.join(" "));
  return {
    number,
    numbers: strongs,
    original: original.join(" "),
    morph: morphs.join(" "),
    phrase,
    zero,
    title: titleParts.join(" · "),
  };
}

function normalizeStrong(value) {
  const m = /^([GH])0*(\d+)/.exec(value);
  return m ? `${m[1]}${Number(m[2])}` : value;
}

let lexiconPromise = null;

async function loadLexicon() {
  if (lexiconPromise) return lexiconPromise;
  lexiconPromise = (async () => {
    const layer = state.manifest?.layers?.lexicon;
    if (!layer) throw new Error("no lexicon layer in manifest");
    const packed = await fetchBytes(`${state.base}/layers/lexicon.json.gz`);
    if (await sha256Hex(packed) !== layer.artifact) {
      throw new Error("lexicon artifact hash mismatch");
    }
    const raw = await gunzip(packed);
    if (await sha256Hex(raw) !== layer.sha256) {
      throw new Error("lexicon plaintext hash mismatch");
    }
    return JSON.parse(new TextDecoder().decode(raw));
  })().catch((err) => {
    lexiconPromise = null;
    throw err;
  });
  return lexiconPromise;
}

function renderLexEntries(info, lexicon) {
  const container = $("strong-entries");
  container.replaceChildren();
  if (info.numbers.length === 0) {
    const p = document.createElement("p");
    p.className = "lex-gloss";
    p.textContent = "No Strong’s number on this tag.";
    container.append(p);
    return;
  }
  for (const number of info.numbers) {
    const entry = lexicon.entries?.[normalizeStrong(number)];
    const section = document.createElement("section");
    section.className = "lex-entry";
    const heading = document.createElement("h3");
    heading.textContent = entry ? `${number} · ${entry.lemma} · ${entry.translit}` : number;
    section.append(heading);
    const gloss = document.createElement("p");
    gloss.className = "lex-gloss";
    gloss.textContent = entry?.gloss || (entry ? "" : "No entry in the current Greek lexicon layer.");
    if (gloss.textContent) section.append(gloss);
    if (entry?.definition) {
      const def = document.createElement("div");
      def.className = "lex-def";
      def.textContent = entry.definition;
      section.append(def);
    }
    if (entry) {
      const credit = document.createElement("p");
      credit.className = "lex-credit";
      credit.textContent = `${entry.source} · ${entry.license}`;
      section.append(credit);
    }
    container.append(section);
  }
  $("strong-source").textContent = lexicon.attribution ?? "";
}

function annotationIndex(record, tokens) {
  const index = { add: new Set(), red: new Set(), par: new Set(), strong: new Map() };
  if (!record) return index;
  for (const [s, e] of record.add ?? []) {
    for (let i = s; i < e; i++) index.add.add(i);
  }
  for (const [s, e] of record.red ?? []) {
    for (let i = s; i < e; i++) index.red.add(i);
  }
  for (const p of record.par ?? []) index.par.add(p);
  for (const [s, e, lemma, morph] of record.w ?? []) {
    const zero = s === e;
    const end = zero ? Math.min(tokens.length, s + 1) : e;
    if (s >= tokens.length) continue;
    const phrase = renderTokens(tokens.slice(s, Math.max(end, s + 1)));
    const info = parseStrong(lemma, morph, phrase, zero);
    for (let i = s; i < end; i++) {
      if (!index.strong.has(i)) index.strong.set(i, info);
    }
  }
  return index;
}

async function openStrong(info) {
  const dialog = $("strong-dialog");
  $("strong-number").textContent = info.number;
  $("strong-original").textContent = info.original;
  $("strong-original").hidden = !info.original;
  $("strong-morph").textContent = info.morph ? `Morphology: ${info.morph}` : "";
  $("strong-morph").hidden = !info.morph;
  $("strong-phrase").textContent = info.phrase
    ? `${info.zero ? "Tagged to" : "Tagged phrase"}: “${info.phrase}”`
    : "";
  $("strong-phrase").hidden = !info.phrase;
  $("strong-entries").replaceChildren();
  $("strong-source").textContent = "";
  if (!dialog.open) dialog.showModal();
  try {
    const lexicon = await loadLexicon();
    renderLexEntries(info, lexicon);
  } catch (err) {
    const p = document.createElement("p");
    p.className = "error";
    p.textContent = `Lexicon layer unavailable: ${err.message}`;
    $("strong-entries").replaceChildren(p);
  }
}

function renderVerse(verse, annotations, options) {
  const p = document.createElement("p");
  p.className = "verse";
  const num = document.createElement("sup");
  num.className = "verse-num";
  num.textContent = `${verse.c}:${verse.v}`;
  p.append(num, document.createTextNode(" "));

  const record = annotations?.byRef.get(`${verse.c}:${verse.v}`);
  const index = annotationIndex(record, verse.tokens);

  for (let i = 0; i < verse.tokens.length; i++) {
    const join = verse.joins
      ? verse.joins[i]
      : (i > 0 ? predictedJoin(verse.tokens[i - 1], verse.tokens[i]) : 0);
    if (i > 0 && join) {
      p.append(document.createTextNode(" "));
    }
    if (options.par && index.par.has(i)) {
      const mark = document.createElement("span");
      mark.className = "par";
      mark.textContent = "¶";
      p.append(mark, document.createTextNode(" "));
    }

    let node = document.createTextNode(verse.tokens[i]);
    if (options.italics && index.add.has(i)) {
      const em = document.createElement("em");
      em.append(node);
      node = em;
    }
    if (options.strongs && index.strong.has(i)) {
      const info = index.strong.get(i);
      const span = document.createElement("span");
      span.className = "strong";
      span.title = info.title;
      span.tabIndex = 0;
      span.setAttribute("role", "button");
      span.setAttribute("aria-label",
        `Strong's ${info.number}${info.original ? `, ${info.original}` : ""}`);
      span.append(node);
      span.addEventListener("click", () => openStrong(info));
      span.addEventListener("keydown", (event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          openStrong(info);
        }
      });
      node = span;
    }
    if (options.red && index.red.has(i)) {
      const span = document.createElement("span");
      span.className = "red";
      span.append(node);
      node = span;
    }
    p.append(node);
  }
  return p;
}

function currentOptions() {
  return {
    strongs: $("opt-strongs").checked,
    italics: $("opt-italics").checked,
    red: $("opt-red").checked,
    par: $("opt-par").checked,
  };
}

function parseHash() {
  const raw = location.hash.replace(/^#\/?/, "");
  if (!raw) return null;
  const [book, chapter] = raw.split("/");
  const usfm = decodeURIComponent(book || "").toUpperCase();
  if (!/^[1-3]?[A-Z]{2,3}$/.test(usfm)) return null;
  const number = Number(chapter);
  return {
    book: usfm,
    chapter: Number.isInteger(number) && number > 0 ? number : null,
  };
}

function currentChapter() {
  return Number(chapterEl.value) || state.decoded?.verses[0]?.c || null;
}

function updateUrlFromState() {
  if (!state.decoded || !state.entry) return;
  const chapter = currentChapter();
  if (!chapter) return;
  const hash = `#${state.entry.usfm}/${chapter}`;
  if (location.hash === hash) return;
  history.replaceState(null, "", `${location.pathname}${location.search}${hash}`);
}

async function navigateFromHash() {
  const target = parseHash();
  if (!target || !state.manifest) return;
  if (!state.manifest.publishedBooks.includes(target.book)) return;
  if (bookEl.value !== target.book) {
    bookEl.value = target.book;
    state.annotations = null;
    await showBook(target.book, target.chapter);
    return;
  }
  const options = [...chapterEl.options];
  const chapter = target.chapter && options.some((o) => Number(o.value) === target.chapter)
    ? target.chapter
    : Number(options[0]?.value);
  if (!chapter) return;
  chapterEl.value = String(chapter);
  updateChapterControls();
  renderCurrent();
  updateUrlFromState();
}

function updateChapterControls() {
  const options = [...chapterEl.options];
  const index = options.findIndex((o) => o.value === chapterEl.value);
  prevChapterEl.disabled = index <= 0;
  nextChapterEl.disabled = index < 0 || index >= options.length - 1;
}

function applyChapterOptions(decoded) {
  const chapters = [...new Set(decoded.verses.map((v) => v.c))];
  const previous = Number(chapterEl.value);
  chapterEl.replaceChildren();
  for (const chapter of chapters) {
    const option = document.createElement("option");
    option.value = String(chapter);
    option.textContent = `Chapter ${chapter}`;
    chapterEl.append(option);
  }
  chapterEl.value = chapters.includes(previous)
    ? String(previous)
    : String(chapters[0]);
  updateChapterControls();
}

function stepChapter(delta) {
  const options = [...chapterEl.options];
  const index = options.findIndex((o) => o.value === chapterEl.value);
  const next = Math.max(0, Math.min(options.length - 1, index + delta));
  if (next !== index) {
    chapterEl.value = options[next].value;
    updateChapterControls();
    renderCurrent();
    updateUrlFromState();
  }
}

function renderCurrent() {
  if (!state.decoded) return;
  const chapter = Number(chapterEl.value) || state.decoded.verses[0]?.c;
  const verses = state.decoded.verses.filter((v) => v.c === chapter);
  const frag = document.createDocumentFragment();
  for (const verse of verses) {
    frag.append(renderVerse(verse, state.annotations, currentOptions()));
  }
  readerEl.replaceChildren(frag);
  chapterHeadingEl.textContent = `${state.entry?.name ?? state.decoded.usfm} ${chapter}`;
}

function updateHashes(bookInfo) {
  const m = state.manifest;
  const lines = [
    `edition         ${state.editionLabel} (${state.edition})`,
    `manifest root   ${m.root}`,
    `textRoot        ${m.canonical.textRoot}`,
    `dictionary      ${m.dictionary.sha256} (${m.dictionary.count} tokens)`,
    `dictionary file ${m.dictionary.artifact} (${m.dictionary.artifactBytes} B)`,
  ];
  if (m.prior) {
    lines.push(`prior           ${m.prior.sha256} (${m.prior.contexts} contexts, ${m.prior.artifactBytes} B gzip)`);
  }
  lines.push(state.release
    ? `release         signed · ${state.release.fingerprint}`
    : "release         unsigned (no release.json)");
  if (m.layers?.lexicon) {
    lines.push(`lexicon         ${m.layers.lexicon.sha256} (${m.layers.lexicon.entries} entries, ${m.layers.lexicon.license})`);
  }
  if (bookInfo) {
    lines.push(
      `book ${bookInfo.entry.usfm} leaf   ${bookInfo.entry.sha256}`,
      `book ${bookInfo.entry.usfm} file   ${bookInfo.entry.artifact} (${bookInfo.shardBytes} B)`,
      `book canonical  ${bookInfo.decoded.canonicalBytes.length} B, ${bookInfo.decoded.totalTokens} tokens`,
    );
    if (state.annotations) {
      lines.push(`annotations     ${state.annotations.layer.sha256} (${state.annotations.layer.records} verses)`);
    }
  }
  hashesEl.textContent = lines.join("\n");
}

async function showBook(usfm, targetChapter = null) {
  try {
    setStatus("pending", `Verifying ${usfm}…`);
    const cached = state.cache.get(usfm);
    let info = cached;
    if (!info) {
      const annotations = await loadAnnotations(usfm, state.manifest);
      const loaded = await loadBook(usfm, state.manifest, state.dictionary, state.prior);
      info = { ...loaded, annotations };
      state.cache.set(usfm, info);
    }
    state.decoded = info.decoded;
    state.annotations = info.annotations;
    state.entry = info.entry;
    applyChapterOptions(info.decoded);
    if (targetChapter && [...chapterEl.options].some((o) => Number(o.value) === targetChapter)) {
      chapterEl.value = String(targetChapter);
      updateChapterControls();
    }
    renderCurrent();
    updateUrlFromState();
    updateHashes(info);
    const ann = info.annotations ? " · annotations ✓" : "";
    const signed = state.release ? " · signed ✓" : " · unsigned";
    setStatus("ok", `Verified · ${state.editionLabel} · manifest ✓ · dictionary ✓ · ${usfm} ✓${ann}${signed}`);
  } catch (err) {
    showError(err);
  }
}

async function loadEditions() {
  try {
    const bytes = await fetchBytes(`${state.base}/editions.json`);
    const data = JSON.parse(new TextDecoder().decode(bytes));
    if (Array.isArray(data.editions) && data.editions.length) return data.editions;
  } catch {
    // Single-edition installations may not have an editions index.
  }
  return [{ id: "bsb", label: "Berean Standard Bible", path: state.base }];
}

function applyBookOptions(manifest) {
  const previous = bookEl.value;
  bookEl.replaceChildren();
  for (const usfm of manifest.publishedBooks) {
    const entry = manifest.books.find((b) => b.usfm === usfm);
    const option = document.createElement("option");
    option.value = usfm;
    option.textContent = entry?.name ?? usfm;
    bookEl.append(option);
  }
  if ([...bookEl.options].some((o) => o.value === previous)) {
    bookEl.value = previous;
  }
}

async function bootstrapEdition(edition) {
  state.base = edition.path.replace(/\/+$/, "");
  state.edition = edition.id;
  state.editionLabel = edition.label;
  state.manifest = null;
  state.dictionary = null;
  state.prior = null;
  state.release = null;
  state.annotations = null;
  state.decoded = null;
  state.entry = null;
  state.cache.clear();

  $("strong-note").textContent = edition.id === "bsb"
    ? "Tagged data from the Berean Standard Bible (CC0). Definitions from STEPBible TBESG (Greek) and Open Scriptures HebrewStrong (Hebrew), both CC BY 4.0; the scripture text and its textRoot are unchanged."
    : "Tagged data from CrossWire KJV. Definitions from STEPBible TBESG (Greek) and Open Scriptures HebrewStrong (Hebrew), both CC BY 4.0; the scripture text and its textRoot are unchanged.";

  setStatus("pending", `Verifying ${edition.label}…`);
  state.manifest = await loadManifest();
  state.release = await loadRelease(state.manifest);
  setStatus("pending", `Verifying ${edition.label} dictionary…`);
  state.dictionary = await loadDictionary(state.manifest);
  state.prior = await loadPrior(state.manifest);
  applyBookOptions(state.manifest);
  const target = state.target;
  if (target && state.manifest.publishedBooks.includes(target.book)) {
    bookEl.value = target.book;
  }
  await showBook(bookEl.value, target?.chapter ?? null);
  state.target = null;
}

async function main() {
  try {
    state.target = parseHash();
    state.editions = await loadEditions();
    editionEl.replaceChildren();
    for (const edition of state.editions) {
      const option = document.createElement("option");
      option.value = edition.id;
      option.textContent = edition.label;
      editionEl.append(option);
    }
    if (state.editions.length <= 1) editionEl.closest("label").hidden = true;
    editionEl.value = state.editions[0].id;

    for (const id of ["opt-strongs", "opt-italics", "opt-red", "opt-par"]) {
      $(id).addEventListener("change", renderCurrent);
    }
    const dialog = $("strong-dialog");
    dialog.addEventListener("click", (event) => {
      if (event.target === dialog) dialog.close();
    });
    bookEl.addEventListener("change", () => {
      state.annotations = null;
      showBook(bookEl.value, 1);
    });
    chapterEl.addEventListener("change", () => {
      updateChapterControls();
      renderCurrent();
      updateUrlFromState();
    });
    prevChapterEl.addEventListener("click", () => stepChapter(-1));
    nextChapterEl.addEventListener("click", () => stepChapter(1));
    copyLinkEl.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(location.href);
        copyLinkEl.textContent = "Copied!";
        setTimeout(() => { copyLinkEl.textContent = "Copy link"; }, 1500);
      } catch {
        window.prompt("Copy this link:", location.href);
      }
    });
    window.addEventListener("hashchange", () => {
      navigateFromHash().catch(showError);
    });
    editionEl.addEventListener("change", async () => {
      const edition = state.editions.find((e) => e.id === editionEl.value);
      if (!edition) return;
      try {
        await bootstrapEdition(edition);
      } catch (err) {
        showError(err);
      }
    });

    await bootstrapEdition(state.editions.find((e) => e.id === editionEl.value));
  } catch (err) {
    showError(err);
  }
}

// Top-level await keeps the document's load event tied to verification.
await main();
