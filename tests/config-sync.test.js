"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const configSource = fs.readFileSync(
  path.join(__dirname, "..", "src", "lib", "config.js"),
  "utf8"
);

// the settings are written to the sync storage after 1 second

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitFor(predicate, timeout = 5000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    if (predicate()) return;
    await delay(25);
  }
  assert.fail("timed out waiting for the condition");
}

function clone(value) {
  return value === undefined ? undefined : JSON.parse(JSON.stringify(value));
}

/**
 * create a fake browser with local and sync storage shared by all the pages
 */
function createBrowser(data = {}) {
  const browser = {
    contexts: [],
    storage: {
      local: { data: clone(data.local) || {}, reads: 0, writes: 0 },
      sync: { data: clone(data.sync) || {}, reads: 0, writes: 0 },
    },
  };

  function emitChange(areaName, changes) {
    for (const context of browser.contexts) {
      for (const listener of context.storageListeners) {
        listener(clone(changes), areaName);
      }
    }
  }

  function createAreaApi(areaName) {
    const area = browser.storage[areaName];
    return {
      QUOTA_BYTES_PER_ITEM: 8192,
      QUOTA_BYTES: 102400,

      get(keys, callback) {
        area.reads++;
        let result = {};
        if (keys === null) {
          result = clone(area.data) || {};
        } else if (typeof keys === "string") {
          if (keys in area.data) result[keys] = clone(area.data[keys]);
        } else if (Array.isArray(keys)) {
          for (const key of keys) {
            if (key in area.data) result[key] = clone(area.data[key]);
          }
        } else {
          for (const key in keys) {
            result[key] =
              key in area.data ? clone(area.data[key]) : clone(keys[key]);
          }
        }
        setTimeout(() => callback(result), 0);
      },

      set(obj, callback) {
        const changes = {};
        for (const key in obj) {
          const oldValue = clone(area.data[key]);
          const newValue = clone(obj[key]);
          if (JSON.stringify(oldValue) !== JSON.stringify(newValue)) {
            changes[key] = { oldValue, newValue };
            if (newValue === undefined) delete area.data[key];
            else area.data[key] = newValue;
          }
        }
        if (Object.keys(changes).length) area.writes++;
        setTimeout(() => {
          if (Object.keys(changes).length) emitChange(areaName, changes);
          if (callback) callback();
        }, 0);
      },
    };
  }

  browser.sendMessage = (from, message, callback) => {
    let responded = false;
    const respond = (value) => {
      if (responded) return;
      responded = true;
      setTimeout(() => {
        if (callback) callback(value);
      }, 0);
    };

    for (const context of browser.contexts) {
      if (context === from) continue;
      for (const listener of context.messageListeners) {
        listener(message, { id: "test" }, respond);
      }
    }

    setTimeout(() => respond(undefined), 50);
  };

  browser.setSync = createAreaApi("sync").set;

  browser.createContext = (role) => {
    const storageListeners = [];
    const messageListeners = [];
    const context = {
      role: role,
      storageListeners: storageListeners,
      messageListeners: messageListeners,
      config: null,
      reloaded: false,
    };

    let pageGlobal = null;
    const sandbox = {
      chrome: {
        i18n: {
          getAcceptLanguages(callback) {
            setTimeout(() => callback(["en"]), 0);
          },
        },
        storage: {
          local: createAreaApi("local"),
          sync: createAreaApi("sync"),
          onChanged: {
            addListener: (listener) => storageListeners.push(listener),
          },
        },
        runtime: {
          getManifest: () => ({ version: "0.0.0" }),
          sendMessage: (message, callback) =>
            browser.sendMessage(context, message, callback),
          onMessage: {
            addListener: (listener) => messageListeners.push(listener),
          },
          reload: () => {
            context.reloaded = true;
          },
          lastError: undefined,
        },
        extension: {
          getBackgroundPage: () =>
            role === "background" ? pageGlobal : {},
        },
      },
      browser: { commands: { update() {} } },
      twpLang: { fixTLanguageCode: (code) => code },
      platformInfo: { supportsCommandsUpdate: () => false },
      TextEncoder: TextEncoder,
      setTimeout: setTimeout,
      clearTimeout: clearTimeout,
      console: console,
    };
    vm.createContext(sandbox);
    // inside the vm "window" is not the same object as the sandbox
    pageGlobal = vm.runInContext("globalThis", sandbox);
    sandbox.window = pageGlobal;
    // clone inside the realm, so instanceof and Map/Set checks keep working
    vm.runInContext(
      `globalThis.structuredClone = (function () {
        function clone(value) {
          if (value instanceof Map) {
            return new Map(Array.from(value, (entry) => [entry[0], clone(entry[1])]));
          }
          if (value instanceof Set) {
            return new Set(Array.from(value, clone));
          }
          if (Array.isArray(value)) {
            return value.map(clone);
          }
          if (value && typeof value === "object") {
            const copy = {};
            for (const key in value) copy[key] = clone(value[key]);
            return copy;
          }
          return value;
        }
        return clone;
      })();`,
      sandbox
    );

    browser.contexts.push(context);
    vm.runInContext(configSource, sandbox, { filename: "config.js" });
    context.config = vm.runInContext("twpConfig", sandbox);

    return context;
  };

  return browser;
}

async function startPage(browser, role) {
  const context = browser.createContext(role);
  await context.config.onReady();
  return context;
}

function askBackground(browser, message) {
  return new Promise((resolve) => {
    browser.sendMessage({}, message, resolve);
  });
}

test("enabling the sync uploads the settings of the device", async () => {
  const browser = createBrowser({
    local: {
      syncSettings: "yes",
      darkMode: "yes",
      customServices: [
        {
          name: "deepl_freeapi",
          apiKey: "SECRET-API-KEY",
          url: "https://api-free.deepl.com",
        },
      ],
      proxyServers: { google: { host: "proxy.local", port: 8080 } },
      uiLanguage: "de",
      hotkeys: { translatePage: "Alt+T" },
    },
  });

  const background = await startPage(browser, "background");
  await waitFor(() => browser.storage.sync.data.customServices);

  const syncData = browser.storage.sync.data;
  assert.equal(syncData.syncSettings.v, "yes");
  assert.equal(syncData.darkMode.v, "yes");

  // the API keys and the proxy configuration must not leave the device
  assert.equal(syncData.customServices.v[0].name, "deepl_freeapi");
  assert.equal(syncData.customServices.v[0].url, "https://api-free.deepl.com");
  assert.equal(syncData.customServices.v[0].apiKey, undefined);
  assert.equal(syncData.hotkeys, undefined);
  assert.equal(syncData.uiLanguage, undefined);
  assert.equal(syncData.proxyServers, undefined);

  assert.equal(background.config.get("darkMode"), "yes");
});

test("a new device applies the settings saved by another device", async () => {
  const browser = createBrowser({
    sync: {
      syncSettings: { twpSyncV1: 1, t: 1000, v: "yes" },
      darkMode: { twpSyncV1: 1, t: 1000, v: "yes" },
    },
  });

  const background = await startPage(browser, "background");

  assert.equal(background.config.get("syncSettings"), "yes");
  assert.equal(background.config.get("darkMode"), "yes");
  assert.equal(browser.storage.local.data.darkMode, "yes");

  // the local defaults must not overwrite the synced settings
  assert.equal(browser.storage.sync.data.pageTranslatorService, undefined);
});

test("a newer local value is not overwritten by an older synced value", async () => {
  const browser = createBrowser({
    local: {
      syncSettings: "yes",
      darkMode: "no",
      __twpSyncTimes: { syncSettings: 5000, darkMode: 5000 },
    },
    sync: {
      syncSettings: { twpSyncV1: 1, t: 1000, v: "yes" },
      darkMode: { twpSyncV1: 1, t: 1000, v: "yes" },
    },
  });

  const background = await startPage(browser, "background");
  assert.equal(background.config.get("darkMode"), "no");

  await waitFor(() => browser.storage.sync.data.darkMode?.v === "no");
});

test("content scripts and the options page never touch the sync storage", async () => {
  const browser = createBrowser({
    local: { syncSettings: "yes" },
    sync: {
      syncSettings: { twpSyncV1: 1, t: 1000, v: "yes" },
      darkMode: { twpSyncV1: 1, t: 1000, v: "yes" },
    },
  });

  await startPage(browser, "background");
  await waitFor(() => browser.storage.sync.data.syncSettings);
  await delay(200);

  const reads = browser.storage.sync.reads;
  const writes = browser.storage.sync.writes;

  const content = await startPage(browser, "content");
  const options = await startPage(browser, "options");
  await delay(100);

  assert.equal(content.config.get("syncSettings"), "yes");
  assert.equal(options.config.get("syncSettings"), "yes");
  assert.equal(browser.storage.sync.reads, reads);
  assert.equal(browser.storage.sync.writes, writes);
});

test("a setting changed in a content script is shared by the background page", async () => {
  const browser = createBrowser({ local: { syncSettings: "yes" } });

  await startPage(browser, "background");
  await waitFor(() => browser.storage.sync.data.syncSettings);
  await delay(200);

  const content = await startPage(browser, "content");
  const writes = browser.storage.sync.writes;

  content.config.set("darkMode", "yes");
  await waitFor(() => browser.storage.sync.data.darkMode?.v === "yes");

  assert.ok(browser.storage.sync.writes > writes);
});

test("disabling the sync stops sharing the settings", async () => {
  const browser = createBrowser({
    local: { syncSettings: "yes", darkMode: "yes" },
  });

  const background = await startPage(browser, "background");
  await waitFor(() => browser.storage.sync.data.darkMode?.v === "yes");

  background.config.set("syncSettings", "no");
  await waitFor(() => browser.storage.sync.data.syncSettings?.v === "no");

  background.config.set("darkMode", "no");
  await delay(1300);
  assert.equal(browser.storage.sync.data.darkMode.v, "yes");
});

test("the sync preference is specific to each device", async () => {
  // a device that disabled the sync is not enabled again by the other devices
  const disabledBrowser = createBrowser({
    local: { syncSettings: "no" },
    sync: {
      syncSettings: { twpSyncV1: 1, t: Date.now() + 60000, v: "yes" },
      darkMode: { twpSyncV1: 1, t: 1000, v: "yes" },
    },
  });
  const disabled = await startPage(disabledBrowser, "background");
  await delay(200);
  assert.equal(disabled.config.get("syncSettings"), "no");
  assert.equal(disabled.config.get("darkMode"), "auto");
  assert.equal(disabledBrowser.storage.sync.data.darkMode.v, "yes");

  // a device that enabled the sync keeps it enabled when another device
  // disables it
  const enabledBrowser = createBrowser({
    local: { syncSettings: "yes" },
    sync: {
      syncSettings: { twpSyncV1: 1, t: 1000, v: "yes" },
      darkMode: { twpSyncV1: 1, t: 1000, v: "yes" },
    },
  });
  const enabled = await startPage(enabledBrowser, "background");
  await delay(200);
  enabledBrowser.setSync({
    syncSettings: { twpSyncV1: 1, t: Date.now() + 60000, v: "no" },
  });
  await delay(300);
  assert.equal(enabled.config.get("syncSettings"), "yes");
});

test("an API key is kept when the service is updated on another device", async () => {
  const browser = createBrowser({
    local: {
      syncSettings: "yes",
      customServices: [
        { name: "libre", apiKey: "LOCAL-KEY", url: "https://a.example" },
      ],
    },
  });

  const background = await startPage(browser, "background");
  await waitFor(() => browser.storage.sync.data.customServices);
  assert.equal(browser.storage.sync.data.customServices.v[0].apiKey, undefined);

  // change made on another device
  browser.setSync({
    customServices: {
      twpSyncV1: 1,
      t: Date.now() + 60000,
      v: [{ name: "libre", url: "https://b.example" }],
    },
  });
  await waitFor(
    () => background.config.get("customServices")[0].url === "https://b.example"
  );

  const services = background.config.get("customServices");
  assert.equal(services[0].apiKey, "LOCAL-KEY");
  assert.equal(services[0].url, "https://b.example");
  assert.equal(browser.storage.local.data.customServices[0].url, "https://b.example");
});

test("a setting too large for the sync storage is reported as an error", async () => {
  const browser = createBrowser({
    local: {
      syncSettings: "yes",
      customDictionary: { huge: "x".repeat(9000) },
    },
  });

  await startPage(browser, "background");
  await waitFor(() => browser.storage.sync.data.syncSettings);
  await delay(300);

  assert.equal(browser.storage.sync.data.customDictionary, undefined);

  const status = await askBackground(browser, { type: "twp-get-sync-status" });
  assert.equal(status.state, "error");
  assert.match(status.message, /customDictionary/);
});

test("resetting the settings keeps the sync enabled and shares the defaults", async () => {
  const browser = createBrowser({
    local: {
      syncSettings: "yes",
      showReleaseNotes: "no",
      darkMode: "no",
    },
  });

  await startPage(browser, "background");
  const options = await startPage(browser, "options");
  await delay(200);

  options.config.restoreToDefault();
  await waitFor(() => options.reloaded);

  assert.equal(options.reloaded, true);
  assert.equal(browser.storage.local.data.syncSettings, "yes");
  assert.equal(browser.storage.local.data.showReleaseNotes, "yes");
  assert.equal(browser.storage.sync.data.showReleaseNotes.v, "yes");
  assert.equal(browser.storage.sync.data.syncSettings.v, "yes");
});
