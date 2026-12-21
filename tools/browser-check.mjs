#!/usr/bin/env node
// Headless browser check using Firefox's Marionette protocol (no extra deps).
// Navigates to the renderer, waits for the verified status, reports the DOM
// state and writes a screenshot.

import net from "node:net";
import { writeFileSync, mkdirSync } from "node:fs";

const PORT = Number(process.env.MARIONETTE_PORT ?? 2828);
const URL = process.env.COREBIBLE_URL ?? "http://localhost:8080/src/renderer/index.html";
const SHOT = process.env.SHOT ?? "test/artifacts/render-bsb.png";

function delay(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

class Marionette {
  constructor(socket) {
    this.socket = socket;
    this.buf = Buffer.alloc(0);
    this.nextId = 1;
    this.pending = new Map();
    this.handshake = null;
    this.handshakeResolve = null;
    socket.on("data", (d) => {
      this.buf = Buffer.concat([this.buf, d]);
      this.pump();
    });
    socket.on("error", (e) => {
      for (const { reject } of this.pending.values()) reject(e);
      this.pending.clear();
    });
  }

  pump() {
    while (true) {
      const colon = this.buf.indexOf(0x3a);
      if (colon < 0) return;
      const length = Number.parseInt(this.buf.subarray(0, colon).toString(), 10);
      if (!Number.isFinite(length)) throw new Error("bad marionette frame");
      if (this.buf.length < colon + 1 + length) return;
      const payload = JSON.parse(this.buf.subarray(colon + 1, colon + 1 + length).toString("utf8"));
      this.buf = this.buf.subarray(colon + 1 + length);
      if (!Array.isArray(payload)) {
        this.handshake = payload;
        if (this.handshakeResolve) this.handshakeResolve(payload);
        continue;
      }
      const [, id, error, result] = payload;
      const waiter = this.pending.get(id);
      if (!waiter) continue;
      this.pending.delete(id);
      if (error) waiter.reject(new Error(`${error.error ?? "marionette"}: ${error.message ?? ""}`));
      else waiter.resolve(result);
    }
  }

  send(name, params = {}) {
    const id = this.nextId++;
    const frame = JSON.stringify([0, id, name, params]);
    this.socket.write(`${Buffer.byteLength(frame)}:${frame}`);
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
    });
  }

  async ready() {
    if (this.handshake) return this.handshake;
    return new Promise((resolve) => {
      this.handshakeResolve = resolve;
    });
  }
}

async function connect() {
  return new Promise((resolve, reject) => {
    const socket = net.connect(PORT, "127.0.0.1", () => resolve(socket));
    socket.once("error", reject);
  });
}

async function main() {
  let socket;
  for (let i = 0; i < 60; i++) {
    try {
      socket = await connect();
      break;
    } catch {
      await delay(250);
    }
  }
  if (!socket) throw new Error(`could not connect to Marionette on ${PORT}`);
  const client = new Marionette(socket);
  const hello = await client.ready();
  console.log("marionette", hello.applicationType, hello.marionetteProtocol);

  await client.send("WebDriver:NewSession", { capabilities: {} });
  await client.send("WebDriver:Navigate", { url: URL });

  let status = "";
  let snapshot = null;
  for (let i = 0; i < 100; i++) {
    await delay(250);
    const result = await client.send("WebDriver:ExecuteScript", {
      script: `return {
        status: document.getElementById('status')?.textContent ?? '',
        verses: document.querySelectorAll('.verse').length,
        strongs: document.querySelectorAll('.strong').length,
        italics: document.querySelectorAll('em').length,
        first: document.querySelector('.verse')?.textContent?.slice(0, 100) ?? '',
        heading: document.getElementById('chapter-heading')?.textContent ?? '',
        chapter: document.getElementById('chapter')?.value ?? '',
        edition: document.getElementById('edition')?.value ?? '',
        hash: location.hash,
        copyLink: !!document.getElementById('copy-link'),
        editionHidden: document.getElementById('edition')?.closest('label')?.hidden ?? false,
        hashes: document.getElementById('hashes')?.textContent ?? ''
      };`,
      args: [],
    });
    snapshot = result.value;
    status = snapshot.status;
    if (status.startsWith("Verified") || status.startsWith("Verification failed")) break;
  }

  console.log(JSON.stringify(snapshot, null, 2));
  if (!status.startsWith("Verified")) throw new Error(`renderer did not verify: ${status}`);
  if (!status.includes("Berean Standard Bible") || !status.includes("GEN")) {
    throw new Error(`unexpected BSB status: ${status}`);
  }
  if (snapshot.edition !== "bsb") throw new Error(`expected BSB edition, got ${snapshot.edition}`);
  if (snapshot.verses !== 31) throw new Error(`expected 31 Genesis 1 verses, got ${snapshot.verses}`);
  if (snapshot.heading !== "Genesis 1") throw new Error(`unexpected heading: ${snapshot.heading}`);
  if (snapshot.hash !== "#GEN/1") throw new Error(`unexpected URL hash: ${snapshot.hash}`);
  if (!snapshot.copyLink) throw new Error("copy-link button is missing");
  if (!status.includes("signed")) throw new Error(`archive is not signed: ${status}`);
  if (!snapshot.hashes.includes("release         signed ·")) throw new Error("release fingerprint missing from hash panel");
  if (!snapshot.first.includes("In the beginning God created the heavens and the earth")) {
    throw new Error(`unexpected Genesis first verse: ${snapshot.first}`);
  }
  if (snapshot.strongs < 1) throw new Error("no Strong's spans rendered");
  if (snapshot.italics < 1) throw new Error("no supplied-word italics rendered");

    // Chapter navigation: Genesis 2 is a 25-verse chapter.
  await client.send("WebDriver:ExecuteScript", {
    script: `const sel = document.getElementById('chapter');
      sel.value = '2';
      sel.dispatchEvent(new Event('change', { bubbles: true }));
      return sel.value;`,
    args: [],
  });
  await delay(300);
  const chapter2 = await client.send("WebDriver:ExecuteScript", {
    script: `return {
      verses: document.querySelectorAll('.verse').length,
      heading: document.getElementById('chapter-heading')?.textContent ?? '',
      first: document.querySelector('.verse')?.textContent?.slice(0, 120) ?? '',
      hash: location.hash
    };`,
    args: [],
  });
  console.log("Genesis 2", JSON.stringify(chapter2.value));
  if (chapter2.value.verses !== 25) throw new Error(`expected 25 Genesis 2 verses, got ${chapter2.value.verses}`);
  if (chapter2.value.heading !== "Genesis 2") throw new Error(`unexpected chapter heading: ${chapter2.value.heading}`);
  if (chapter2.value.hash !== "#GEN/2") throw new Error(`unexpected chapter URL hash: ${chapter2.value.hash}`);
  if (!chapter2.value.first.includes("Thus the heavens and the earth were completed")) {
    throw new Error(`unexpected Genesis 2 first verse: ${chapter2.value.first}`);
  }
  await client.send("WebDriver:ExecuteScript", {
    script: `const sel = document.getElementById('chapter');
      sel.value = '1';
      sel.dispatchEvent(new Event('change', { bubbles: true }));
      return sel.value;`,
    args: [],
  });
  await delay(200);

  const shot = await client.send("WebDriver:TakeScreenshot", { full: true });
  const base64 = typeof shot === "string" ? shot : shot.value;
  mkdirSync("test/artifacts", { recursive: true });
  writeFileSync(SHOT, Buffer.from(base64, "base64"));
  console.log(`screenshot ${SHOT}`);

  const panel = await client.send("WebDriver:ExecuteScript", {
    script: `const first = document.querySelector('.strong');
      if (!first) return { open: false };
      first.click();
      return { open: true };`,
    args: [],
  });
  if (!panel.value.open) throw new Error("Genesis has no Strong's spans");

  let number = "";
  let entries = "";
  let source = "";
  for (let i = 0; i < 60; i++) {
    await delay(250);
    const result = await client.send("WebDriver:ExecuteScript", {
      script: `return {
        number: document.getElementById('strong-number')?.textContent ?? '',
        entries: document.getElementById('strong-entries')?.textContent ?? '',
        source: document.getElementById('strong-source')?.textContent ?? ''
      };`,
      args: [],
    });
    number = result.value.number;
    entries = result.value.entries;
    source = result.value.source;
    if (entries.length > 20) break;
  }
  console.log("Genesis Strong's", JSON.stringify({
    number, chars: entries.length, source: source.slice(0, 120),
  }));
  if (!number.startsWith("H")) throw new Error(`expected a Hebrew tag, got ${number}`);
  if (entries.length <= 20) throw new Error("Gen 1:1 lexicon definition did not render");
  if (!source.includes("Open Scriptures")) throw new Error("Hebrew attribution missing");

  const shot2 = await client.send("WebDriver:TakeScreenshot", { full: true });
  const base642 = typeof shot2 === "string" ? shot2 : shot2.value;
  const panelShot = SHOT.replace(/\.png$/i, "-strong.png");
  writeFileSync(panelShot, Buffer.from(base642, "base64"));
  console.log(`screenshot ${panelShot}`);

  // Jonah: check a second book and the H1697 "word" entry.
  await client.send("WebDriver:ExecuteScript", {
    script: "document.getElementById('strong-dialog').close();",
    args: [],
  });
  await client.send("WebDriver:ExecuteScript", {
    script: `const sel = document.getElementById('book');
      sel.value = 'JON';
      sel.dispatchEvent(new Event('change', { bubbles: true }));
      return sel.value;`,
    args: [],
  });
  let jonahStatus = "";
  let jonahVerses = 0;
  let jonahFirst = "";
  for (let i = 0; i < 100; i++) {
    await delay(250);
    const result = await client.send("WebDriver:ExecuteScript", {
      script: `return {
        status: document.getElementById('status')?.textContent ?? '',
        verses: document.querySelectorAll('.verse').length,
        first: document.querySelector('.verse')?.textContent?.slice(0, 100) ?? '',
        heading: document.getElementById('chapter-heading')?.textContent ?? '',
        hash: location.hash
      };`,
      args: [],
    });
    jonahStatus = result.value.status;
    jonahVerses = result.value.verses;
    jonahFirst = result.value.first;
    if (jonahStatus.startsWith("Verified") && jonahStatus.includes("JON")) break;
  }
  console.log("Jonah", JSON.stringify({ status: jonahStatus, verses: jonahVerses, first: jonahFirst }));
  if (!jonahStatus.startsWith("Verified") || !jonahStatus.includes("JON")) {
    throw new Error(`Jonah did not verify: ${jonahStatus}`);
  }
  if (jonahVerses !== 17) throw new Error(`expected 17 Jonah 1 verses, got ${jonahVerses}`);
  if (!jonahStatus.includes("JON")) throw new Error(`unexpected Jonah status: ${jonahStatus}`);
  if (!jonahFirst.includes("Now the word of the LORD came to Jonah")) throw new Error(`unexpected Jonah first verse: ${jonahFirst}`);

  const jonahPanel = await client.send("WebDriver:ExecuteScript", {
    script: `const first = document.querySelector('.strong');
      if (!first) return { open: false };
      first.click();
      return { open: true };`,
    args: [],
  });
  if (!jonahPanel.value.open) throw new Error("Jonah has no Strong's spans");
  let jonahNumber = "";
  let jonahEntries = "";
  for (let i = 0; i < 60; i++) {
    await delay(250);
    const result = await client.send("WebDriver:ExecuteScript", {
      script: `return {
        number: document.getElementById('strong-number')?.textContent ?? '',
        entries: document.getElementById('strong-entries')?.textContent ?? ''
      };`,
      args: [],
    });
    jonahNumber = result.value.number;
    jonahEntries = result.value.entries;
    if (jonahEntries.length > 20) break;
  }
  console.log("Jonah Strong's", JSON.stringify({ number: jonahNumber, chars: jonahEntries.length }));
  if (!jonahNumber.startsWith("H")) throw new Error(`expected a Hebrew Jonah tag, got ${jonahNumber}`);
  if (jonahEntries.length <= 20) throw new Error("Jonah lexicon definition did not render");

  const shot3 = await client.send("WebDriver:TakeScreenshot", { full: true });
  const base643 = typeof shot3 === "string" ? shot3 : shot3.value;
  const jonahShot = SHOT.replace(/\.png$/i, "-jonah.png");
  writeFileSync(jonahShot, Buffer.from(base643, "base64"));
  console.log(`screenshot ${jonahShot}`);

  // Deep link / reload: open the site directly at Genesis 2.
  const baseUrl = URL.split("#")[0];
  await client.send("WebDriver:Navigate", { url: `${baseUrl}#GEN/2` });
  let deepStatus = "";
  let deepVerses = 0;
  let deepHeading = "";
  let deepHash = "";
  for (let i = 0; i < 100; i++) {
    await delay(250);
    const result = await client.send("WebDriver:ExecuteScript", {
      script: `return {
        status: document.getElementById('status')?.textContent ?? '',
        verses: document.querySelectorAll('.verse').length,
        heading: document.getElementById('chapter-heading')?.textContent ?? '',
        hash: location.hash
      };`,
      args: [],
    });
    deepStatus = result.value.status;
    deepVerses = result.value.verses;
    deepHeading = result.value.heading;
    deepHash = result.value.hash;
    if (deepStatus.startsWith("Verified") && deepVerses > 0) break;
  }
  console.log("Deep link", JSON.stringify({ status: deepStatus, verses: deepVerses, heading: deepHeading, hash: deepHash }));
  if (!deepStatus.startsWith("Verified")) throw new Error(`deep link did not verify: ${deepStatus}`);
  if (deepVerses !== 25 || deepHeading !== "Genesis 2" || deepHash !== "#GEN/2") {
    throw new Error(`deep link did not restore Genesis 2: ${deepVerses} ${deepHeading} ${deepHash}`);
  }

  await client.send("WebDriver:DeleteSession", {});
  socket.end();
  console.log("BROWSER OK");
}

main().catch((err) => {
  console.error(`BROWSER FAILED: ${err.message}`);
  process.exit(1);
});
