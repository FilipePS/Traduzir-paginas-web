const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const source = fs.readFileSync(
  path.join(__dirname, "../src/background/tabLanguageDetection.js"),
  "utf8"
);

function loadDetector({ platformInfo, nativeResult, textResult }) {
  const calls = [];
  const sandbox = {
    platformInfo,
    checkedLastError() {},
    chrome: {
      tabs: {
        detectLanguage(tabId, callback) {
          calls.push(["native", tabId]);
          callback(nativeResult);
        },
        sendMessage(tabId, message, options, callback) {
          calls.push(["text", tabId, message, options]);
          callback(textResult);
        },
      },
    },
  };
  vm.runInNewContext(`${source}\nthis.detect = detectTabLanguage;`, sandbox);
  return { detect: sandbox.detect, calls };
}

test("desktop Firefox falls back to page text when native detection is unknown", () => {
  const { detect, calls } = loadDetector({
    platformInfo: { isDesktop: { any: true }, isMobile: { any: false }, isFirefox: true, isOpera: false },
    nativeResult: "und",
    textResult: "zh-CN",
  });
  let detected;
  detect(7, (result) => { detected = result; });
  assert.equal(detected, "zh-CN");
  assert.deepEqual(JSON.parse(JSON.stringify(calls)), [
    ["native", 7],
    ["text", 7, { action: "detectLanguageUsingTextContent" }, { frameId: 0 }],
  ]);
});

test("desktop Firefox keeps a native language result", () => {
  const { detect, calls } = loadDetector({
    platformInfo: { isDesktop: { any: true }, isMobile: { any: false }, isFirefox: true, isOpera: false },
    nativeResult: "en-US",
    textResult: "zh-CN",
  });
  let detected;
  detect(7, (result) => { detected = result; });
  assert.equal(detected, "en-US");
  assert.deepEqual(calls, [["native", 7]]);
});
