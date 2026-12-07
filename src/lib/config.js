"use strict";

const twpConfig = (function () {
  /** @type {function[]} */
  const observers = [];
  const defaultTargetLanguages = ["en", "es", "de"];
  /**
   * all configName available
   * @typedef {"uiLanguage" | "syncSettings" | "pageTranslatorService" | "textTranslatorService" | "textToSpeechService" | "enabledServices" | "ttsSpeed" | "ttsVolume" | "targetLanguage" | "targetLanguageTextTranslation" | "targetLanguages" | "alwaysTranslateSites" | "neverTranslateSites" | "sitesToTranslateWhenHovering" | "langsToTranslateWhenHovering" | "alwaysTranslateLangs" | "neverTranslateLangs" | "customDictionary" | "showTranslatePageContextMenu" | "showTranslateSelectedContextMenu" | "showButtonInTheAddressBar" | "showOriginalTextWhenHovering" | "showTranslateSelectedButton" | "whenShowMobilePopup" | "useOldPopup" | "darkMode" | "popupBlueWhenSiteIsTranslated" | "popupPanelSection" | "showReleaseNotes" | "dontShowIfIsNotValidText" | "dontShowIfPageLangIsTargetLang" | "dontShowIfPageLangIsUnknown" | "dontShowIfSelectedTextIsTargetLang" | "dontShowIfSelectedTextIsUnknown" | "hotkeys" | "expandPanelTranslateSelectedText" | "translateTag_pre" | "enableIframePageTranslation" | "dontSortResults" | "translateDynamicallyCreatedContent" | "autoTranslateWhenClickingALink" | "translateSelectedWhenPressTwice" | "translateTextOverMouseWhenPressTwice" | "translateClickingOnce" | "enableDiskCache" | "useAlternativeService" | "customServices" | "showMobilePopupOnDesktop" | "popupMobileKeepOnScren" | "popupMobilePosition" | "addPaddingToPage" | "proxyServers"} DefaultConfigNames
   */
  const defaultConfig = {
    uiLanguage: "default",
    syncSettings: "no", // yes no
    pageTranslatorService: "google", // google yandex bing
    textTranslatorService: "google", // google yandex bing deepl
    textToSpeechService: "google", // google bing
    enabledServices: ["google", "bing", "yandex", "deepl"],
    ttsSpeed: 1.0,
    ttsVolume: 1.0,
    targetLanguage: null,
    targetLanguageTextTranslation: null,
    targetLanguages: [], // "en", "es", "de"
    alwaysTranslateSites: [],
    neverTranslateSites: [],
    sitesToTranslateWhenHovering: [],
    langsToTranslateWhenHovering: [],
    alwaysTranslateLangs: [],
    neverTranslateLangs: [],
    customDictionary: new Map(),
    showTranslatePageContextMenu: "yes",
    showTranslateSelectedContextMenu: "yes",
    showButtonInTheAddressBar: "yes",
    showOriginalTextWhenHovering: "no",
    showTranslateSelectedButton: "yes",
    whenShowMobilePopup: "when-necessary", // when-necessary only-when-i-touch always-show
    useOldPopup: "yes",
    darkMode: "auto", // auto yes no
    popupBlueWhenSiteIsTranslated: "yes",
    popupPanelSection: 1,
    showReleaseNotes: "yes",
    dontShowIfIsNotValidText: "yes",
    dontShowIfPageLangIsTargetLang: "no",
    dontShowIfPageLangIsUnknown: "no",
    dontShowIfSelectedTextIsTargetLang: "no",
    dontShowIfSelectedTextIsUnknown: "no",
    hotkeys: {}, // Hotkeys are obtained from the manifest file
    expandPanelTranslateSelectedText: "no",
    translateTag_pre: "yes",
    enableIframePageTranslation: "yes",
    dontSortResults: "no",
    translateDynamicallyCreatedContent: "yes",
    autoTranslateWhenClickingALink: "no",
    translateSelectedWhenPressTwice: "no",
    translateTextOverMouseWhenPressTwice: "no",
    translateClickingOnce: "no",
    enableDiskCache: "no",
    useAlternativeService: "yes",
    customServices: [],
    showMobilePopupOnDesktop: "no",
    popupMobileKeepOnScren: "no",
    popupMobilePosition: "top", // top bottom
    addPaddingToPage: "no",
    proxyServers: {},
  };
  const config = structuredClone(defaultConfig);

  let onReadyObservers = [];
  let configIsReady = false;
  let onReadyResolvePromise;
  const onReadyPromise = new Promise(
    (resolve) => (onReadyResolvePromise = resolve)
  );

  /**
   * this function is executed when de config is ready
   */
  function readyConfig() {
    configIsReady = true;
    onReadyObservers.forEach((callback) => callback());
    onReadyObservers = [];
    onReadyResolvePromise();
  }

  const twpConfig = {};

  /**
   * create a listener to run when the settings are ready
   * @param {function} callback
   * @returns {Promise}
   */
  twpConfig.onReady = function (callback = null) {
    if (callback) {
      if (configIsReady) {
        callback();
      } else {
        onReadyObservers.push(callback);
      }
    }
    return onReadyPromise;
  };

  /**
   * get the value of a config
   * @example
   * twpConfig.get("targetLanguages")
   * // returns ["en", "es", "de"]
   * @param {DefaultConfigNames} name
   * @returns {*} value
   */
  twpConfig.get = function (name) {
    return config[name];
  };

  /**
   * set the value of a config
   * @example
   * twpConfig.set("showReleaseNotes", "no")
   * @param {DefaultConfigNames} name
   * @param {*} value
   */
  twpConfig.set = function (name, value) {
    // @ts-ignore
    config[name] = value;
    const obj = {};
    obj[name] = toObjectOrArrayIfTypeIsMapOrSet(value);
    chrome.storage.local.set(obj);

    // the sync storage is handled only by the background page, it listens to
    // the local storage changes and shares the settings with the other devices

    observers.forEach((callback) => callback(name, value));
  };

  /**
   * export config as JSON string
   * @returns {string} configJSON
   */
  twpConfig.export = function () {
    const r = {
      timeStamp: Date.now(),
      version: chrome.runtime.getManifest().version,
    };

    for (const key in defaultConfig) {
      //@ts-ignore
      r[key] = toObjectOrArrayIfTypeIsMapOrSet(twpConfig.get(key));
    }

    return JSON.stringify(r, null, 4);
  };

  /**
   * import config and reload the extension
   * @param {string} configJSON
   */
  twpConfig.import = function (configJSON) {
    const newconfig = JSON.parse(configJSON);

    const newValues = {};
    for (const key in defaultConfig) {
      if (typeof newconfig[key] !== "undefined") {
        let value = newconfig[key];
        value = fixObjectType(key, value);
        //@ts-ignore
        newValues[key] = toObjectOrArrayIfTypeIsMapOrSet(value);
      }
    }

    // write all the values at once, so the background page can share them with
    // the sync storage before the extension is reloaded
    chrome.storage.local.set(newValues, () => {
      for (const key in newValues) {
        //@ts-ignore
        config[key] = fixObjectType(key, newValues[key]);
      }

      if (platformInfo.supportsCommandsUpdate()) {
        for (const name in config.hotkeys) {
          browser.commands.update({
            name: name,
            shortcut: config.hotkeys[name],
          });
        }
      }

      requestSyncFlush(() => chrome.runtime.reload());
    });
  };

  /**
   * restore the config to default and reaload the extension
   */
  twpConfig.restoreToDefault = function () {
    // try to reset the keyboard shortcuts
    if (platformInfo.supportsCommandsUpdate()) {
      for (const name of Object.keys(
        chrome.runtime.getManifest().commands || {}
      )) {
        const info = chrome.runtime.getManifest().commands[name];
        if (info.suggested_key && info.suggested_key.default) {
          browser.commands.update({
            name: name,
            shortcut: info.suggested_key.default,
          });
        } else {
          browser.commands.update({
            name: name,
            shortcut: "",
          });
        }
      }
    }

    // the sync preference belongs to this device, so resetting the settings
    // does not disable the sync on all the other devices
    const newConfig = Object.assign({}, defaultConfig);
    //@ts-ignore
    newConfig.syncSettings = config.syncSettings;

    twpConfig.import(JSON.stringify(newConfig));
  };

  /**
   * create a listener to run when a config changes
   * @param {function} callback
   */
  twpConfig.onChanged = function (callback) {
    observers.push(callback);
  };

  // settings that are specific to each device and are not synced
  const notSyncedConfigNames = [
    "hotkeys",
    "uiLanguage",
    "proxyServers",
    "enableDiskCache",
    "popupMobilePosition",
    "showMobilePopupOnDesktop",
  ];
  // values inside a setting that must never be sent to the sync storage
  const secretConfigFields = {
    customServices: ["apiKey"],
  };
  // the writes to the sync storage are delayed so the browser quotas are not exceeded
  const syncWriteDelay = 1000;
  // maximum time to wait for the sync storage before using the local settings
  const syncStorageTimeout = 3000;
  // name of the local setting that stores the time of the last change of each setting
  const syncTimesName = "__twpSyncTimes";
  // marks a value saved in the sync storage by this version of the extension
  const syncEnvelopeName = "twpSyncV1";
  // whether this device has already saved its own sync preference
  let hasLocalSyncSettings = false;

  // the sync storage is used only by the background page, the other pages
  // read and write the local storage and receive the synced settings through
  // the local storage changes
  const isBackgroundPage = (() => {
    try {
      return (
        typeof chrome.extension?.getBackgroundPage === "function" &&
        chrome.extension.getBackgroundPage() === window
      );
    } catch {
      return false;
    }
  })();

  /** @type {Object<string, *>} */
  let pendingConfigToSync = {};
  /** @type {number | null} */
  let syncWriteTimeout = null;
  /** @type {Object<string, number>} time of the last change of each setting */
  let syncTimes = {};
  /** @type {Object<string, string>} values received from the sync storage */
  let valuesAppliedFromSync = {};
  /** @type {{state: string, message?: string, time: number}} */
  let syncStatus = { state: "off", time: 0 };

  /**
   * check if the browser sync storage is available
   * @returns {boolean}
   */
  function isSyncAvailable() {
    try {
      return !!chrome.storage.sync;
    } catch {
      return false;
    }
  }

  /**
   * check if a setting can be saved in the sync storage
   * @param {string} name
   * @returns {boolean}
   */
  function isSyncableConfigName(name) {
    return (
      Object.prototype.hasOwnProperty.call(defaultConfig, name) &&
      !notSyncedConfigNames.includes(name)
    );
  }

  /**
   * get the size of a string in bytes, the sync storage quota is in bytes
   * @param {string} str
   * @returns {number}
   */
  function getByteLength(str) {
    return new TextEncoder().encode(str).length;
  }

  /**
   * send the sync status to the pages that are listening to it
   * @param {"off"|"pending"|"ok"|"error"} state
   * @param {string} [message]
   */
  function setSyncStatus(state, message) {
    syncStatus = { state: state, time: Date.now() };
    if (message) syncStatus.message = message;

    try {
      chrome.runtime.sendMessage(
        { type: "twp-sync-status", status: syncStatus },
        () => {
          // there may be no page listening to the status
          if (chrome.runtime.lastError) return;
        }
      );
    } catch {
      // the runtime is not available
    }
  }

  /**
   * remove the values that must not be shared with the other devices
   * @param {string} name
   * @param {*} value
   * @returns {*}
   */
  function sanitizeValueForSync(name, value) {
    const fields = secretConfigFields[name];
    if (!fields || !Array.isArray(value)) return value;

    return value.map((item) => {
      if (!item || typeof item !== "object") return item;
      const copy = Object.assign({}, item);
      for (const field of fields) delete copy[field];
      return copy;
    });
  }

  /**
   * keep the local secret values when a setting is received from another device
   * @param {string} name
   * @param {*} value
   * @returns {*}
   */
  function mergeSyncedValue(name, value) {
    if (name !== "customServices" || !Array.isArray(value)) return value;

    const localServices = new Map();
    for (const service of config.customServices) {
      if (service && service.name) localServices.set(service.name, service);
    }

    return value.map((service) => {
      const localService = service && localServices.get(service.name);
      if (localService && localService.apiKey) {
        return Object.assign({}, service, { apiKey: localService.apiKey });
      }
      return service;
    });
  }

  /**
   * the sync storage keeps the time of the last change together with the value
   * @param {string} name
   * @param {*} value
   * @returns {Object}
   */
  function wrapValueForSync(name, value) {
    const item = {
      t: syncTimes[name] || Date.now(),
      v: value,
    };
    item[syncEnvelopeName] = 1;
    return item;
  }

  /**
   * read a value saved in the sync storage
   * @param {*} item
   * @returns {{t: number, v: *}}
   */
  function unwrapValueFromSync(item) {
    if (item && typeof item === "object" && item[syncEnvelopeName] === 1) {
      return item;
    }
    // value saved by an older version of the extension, the local value wins
    return { t: 0, v: item };
  }

  /**
   * save the time of the last change of each setting
   */
  function saveSyncTimes() {
    const obj = {};
    obj[syncTimesName] = syncTimes;
    chrome.storage.local.set(obj);
  }

  /**
   * remember the values received from the sync storage, so they are not sent
   * back to the sync storage
   * @param {Object} values
   * @param {Object} times
   */
  function writeAppliedFromSync(values, times) {
    Object.assign(syncTimes, times);
    saveSyncTimes();
    for (const name in values) {
      valuesAppliedFromSync[name] = JSON.stringify(values[name]);
    }
  }

  /**
   * save settings in the sync storage (the write is delayed)
   * @param {Object} obj
   */
  function saveToSync(obj) {
    const now = Date.now();
    for (const name in obj) {
      if (!isSyncableConfigName(name)) continue;
      pendingConfigToSync[name] = obj[name];
      syncTimes[name] = now;
    }

    scheduleSyncFlush();
  }

  function scheduleSyncFlush() {
    if (syncWriteTimeout !== null) clearTimeout(syncWriteTimeout);
    syncWriteTimeout = setTimeout(flushConfigToSync, syncWriteDelay);
  }

  /**
   * write the pending settings to the sync storage
   * @param {function} [callback]
   */
  function flushConfigToSync(callback) {
    if (syncWriteTimeout !== null) {
      clearTimeout(syncWriteTimeout);
      syncWriteTimeout = null;
    }

    const pending = pendingConfigToSync;
    pendingConfigToSync = {};
    saveSyncTimes();

    if (!isSyncAvailable()) {
      if (callback) callback();
      return;
    }

    // the sync storage has a limit for the size of each setting
    const quotaPerItem = chrome.storage.sync.QUOTA_BYTES_PER_ITEM || 8192;
    const items = {};
    let skippedName = null;
    for (const name in pending) {
      const value = sanitizeValueForSync(
        name,
        toObjectOrArrayIfTypeIsMapOrSet(pending[name])
      );
      const item = wrapValueForSync(name, value);
      const size = getByteLength(name) + getByteLength(JSON.stringify(item));
      if (size > quotaPerItem) {
        console.warn(
          `TWP: the setting "${name}" is too large to be synced (${size} bytes)`
        );
        skippedName = name;
        continue;
      }
      items[name] = item;
    }

    if (skippedName) {
      setSyncStatus(
        "error",
        `The setting "${skippedName}" is too large to be synced`
      );
    }

    if (!Object.keys(items).length) {
      if (callback) callback();
      return;
    }

    if (!skippedName && config.syncSettings === "yes") setSyncStatus("pending");
    chrome.storage.sync.set(items, () => {
      const error = chrome.runtime.lastError;
      if (error) {
        console.warn(
          "TWP: unable to save the settings in the sync storage: " +
            error.message
        );
        setSyncStatus("error", error.message);
      } else if (!skippedName) {
        setSyncStatus(config.syncSettings === "yes" ? "ok" : "off");
      }
      if (callback) callback();
    });
  }

  /**
   * save all the settings in the sync storage
   */
  function saveConfigToSync() {
    const obj = {};
    for (const name in defaultConfig) {
      if (!isSyncableConfigName(name)) continue;
      // @ts-ignore
      obj[name] = toObjectOrArrayIfTypeIsMapOrSet(config[name]);
    }
    saveToSync(obj);
  }

  /**
   * read the settings from the sync storage, giving up after a timeout
   * @param {function(Object, *)} callback
   */
  function getSyncStorage(callback) {
    let finished = false;
    const finish = (data, error) => {
      if (finished) return;
      finished = true;
      clearTimeout(timeout);
      callback(data, error);
    };
    const timeout = setTimeout(() => {
      finish(null, { message: "The sync storage did not respond in time" });
    }, syncStorageTimeout);

    try {
      chrome.storage.sync.get(null, (data) => {
        finish(data, chrome.runtime.lastError || null);
      });
    } catch (error) {
      finish(null, error);
    }
  }

  /**
   * read the settings saved in the sync storage and apply them to this device
   *
   * the settings are only used when the sync is enabled, either on this device
   * or on another device using the same browser sync account
   * @param {function(Object)} callback called with the settings applied
   */
  function loadSyncedConfig(callback) {
    if (!isBackgroundPage) return callback({});
    if (!isSyncAvailable()) {
      setSyncStatus("off");
      return callback({});
    }

    getSyncStorage((synced, error) => {
      if (error) {
        setSyncStatus("error", error.message || String(error));
        return callback({});
      }

      const remoteSyncSettings = synced.syncSettings
        ? unwrapValueFromSync(synced.syncSettings)
        : null;

      // the sync preference is specific to each device, so the value saved in
      // the sync storage only enables the sync on a device that never saved it
      const syncWasEnabledOnAnotherDevice =
        !hasLocalSyncSettings &&
        !!remoteSyncSettings &&
        remoteSyncSettings.v === "yes";

      if (config.syncSettings !== "yes" && !syncWasEnabledOnAnotherDevice) {
        setSyncStatus("off");
        return callback({});
      }

      const applied = {};
      const appliedTimes = {};
      const toUpload = {};

      if (config.syncSettings !== "yes") {
        // the sync was enabled on the other devices, use the same preference here
        applied.syncSettings = "yes";
        appliedTimes.syncSettings = remoteSyncSettings.t;
      } else if (remoteSyncSettings && remoteSyncSettings.v !== "yes") {
        // this device has the sync enabled, share its preference again
        saveToSync({ syncSettings: "yes" });
      }

      for (const name in synced) {
        if (name === "syncSettings" || !isSyncableConfigName(name)) continue;

        const remote = unwrapValueFromSync(synced[name]);
        if (remote.t < (syncTimes[name] || 0)) {
          // the local value is newer than the value saved by another device
          toUpload[name] = config[name];
          continue;
        }

        applied[name] = mergeSyncedValue(name, remote.v);
        appliedTimes[name] = remote.t;
      }

      // the sync is enabled and the sync storage is empty (for example, after
      // the browser sync was reset), so share the local settings
      if (!Object.keys(synced).length) {
        saveConfigToSync();
      }

      for (const name in toUpload) {
        saveToSync({ [name]: toUpload[name] });
      }

      if (!Object.keys(applied).length) {
        setSyncStatus("ok");
        return callback({});
      }

      writeAppliedFromSync(applied, appliedTimes);

      // keep a local copy, so the settings are available even if the browser
      // sync service is temporarily unavailable
      chrome.storage.local.set(applied, () => callback(applied));
    });
  }

  /**
   * copy the settings changed on another device to the local storage
   * @param {Object} changes
   */
  function applySyncedChanges(changes) {
    // a device that disabled the sync does not follow the other devices
    if (config.syncSettings !== "yes") return;

    const applied = {};
    const appliedTimes = {};
    const toUpload = {};

    for (const name in changes) {
      if (!isSyncableConfigName(name)) continue;
      // the sync preference of each device is not changed by the other devices
      if (name === "syncSettings") continue;
      if (typeof changes[name].newValue === "undefined") continue;

      const remote = unwrapValueFromSync(changes[name].newValue);
      if (remote.t < (syncTimes[name] || 0)) {
        // the local value is newer, share it instead of overwriting it
        toUpload[name] = config[name];
        continue;
      }

      applied[name] = mergeSyncedValue(name, remote.v);
      appliedTimes[name] = remote.t;
    }

    for (const name in toUpload) {
      saveToSync({ [name]: toUpload[name] });
    }

    if (!Object.keys(applied).length) return;

    writeAppliedFromSync(applied, appliedTimes);

    // the local storage listener updates the config and notifies the observers
    chrome.storage.local.set(applied);
    if (syncStatus.state !== "error") {
      // do not hide the error of a setting that could not be synced
      setSyncStatus("ok");
    }
  }

  /**
   * ask the background page to save the settings in the sync storage
   * @param {function} [callback] called when the settings were saved or after a timeout
   */
  function requestSyncFlush(callback) {
    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      clearTimeout(timeout);
      if (callback) callback();
    };
    const timeout = setTimeout(finish, 1000);

    try {
      chrome.runtime.sendMessage({ type: "twp-sync-now" }, () => {
        // the background page may not be available
        if (chrome.runtime.lastError) return;
        finish();
      });
    } catch {
      finish();
    }
  }

  // listen to storage changes
  chrome.storage.onChanged.addListener((changes, areaName) => {
    twpConfig.onReady(function () {
      if (areaName === "local") {
        for (const name in changes) {
          if (name === syncTimesName) continue;

          const newValue = changes[name].newValue;
          if (config[name] !== newValue) {
            config[name] = fixObjectType(name, newValue);
            observers.forEach((callback) => callback(name, newValue));
          }

          if (!isBackgroundPage || !isSyncableConfigName(name)) continue;

          const serialized = JSON.stringify(newValue);
          if (valuesAppliedFromSync[name] === serialized) {
            // this value was received from the sync storage
            delete valuesAppliedFromSync[name];
            continue;
          }

          if (name !== "syncSettings" && config.syncSettings !== "yes") {
            // the sync is disabled on this device
            continue;
          }

          if (name === "syncSettings" && newValue === "yes") {
            // share all the settings of this device with the other devices
            saveConfigToSync();
          } else {
            saveToSync({ [name]: newValue });
          }
        }
      } else if (areaName === "sync" && isBackgroundPage) {
        // settings changed on another device
        applySyncedChanges(changes);
      }
    });
  });

  if (isBackgroundPage) {
    chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
      if (!message || typeof message !== "object") return;

      if (message.type === "twp-get-sync-status") {
        sendResponse(syncStatus);
        return;
      }

      if (message.type === "twp-sync-now") {
        // the settings must be shared before the extension is reloaded
        twpConfig.onReady(() => {
          chrome.storage.local.get(null, (onGot) => {
            if (onGot[syncTimesName]) syncTimes = onGot[syncTimesName];
            for (const name in onGot) {
              if (name === syncTimesName) continue;
              // @ts-ignore
              config[name] = fixObjectType(name, onGot[name]);
            }

            if (!isSyncAvailable()) {
              if (sendResponse) sendResponse({ ok: false });
              return;
            }

            if (config.syncSettings === "yes") {
              saveConfigToSync();
            } else {
              saveToSync({ syncSettings: config.syncSettings });
            }
            flushConfigToSync(() => {
              if (sendResponse) sendResponse({ ok: true });
            });
          });
        });
        return true;
      }
    });
  }

  // load config
  chrome.i18n.getAcceptLanguages((acceptedLanguages) => {
    // the local settings are loaded first, so they are available even if the
    // sync storage is slow or unavailable
    chrome.storage.local.get(null, (onGot) => {
      // the time of the last change of each setting, it is used to decide
      // which value is newer when the sync storage has a different value
      if (onGot[syncTimesName] && typeof onGot[syncTimesName] === "object") {
        syncTimes = onGot[syncTimesName];
      }
      delete onGot[syncTimesName];

      // load config; convert object/array to map/set if necessary
      for (const name in onGot) {
        config[name] = fixObjectType(name, onGot[name]);
      }

      // a device that already saved its preference is not enabled again by the
      // sync storage
      hasLocalSyncSettings =
        Object.prototype.hasOwnProperty.call(onGot, "syncSettings");

      // settings saved in the sync storage are shared by all devices
      loadSyncedConfig((syncedConfig) => {
        // settings saved in the sync storage have priority over the local ones
        for (const name in syncedConfig) {
          config[name] = fixObjectType(name, syncedConfig[name]);
        }

        // if there are any targetLanguage undefined, replace them
        if (config.targetLanguages.some((tl) => !tl)) {
          config.targetLanguages = [...defaultTargetLanguages];
          chrome.storage.local.set({
            targetLanguages: config.targetLanguages,
          });
        }

        // Probably at this point it doesn't have 3 target languages.

        // try to get the 3 target languages through the user defined languages in the browser configuration.
        for (let lang of acceptedLanguages) {
          if (config.targetLanguages.length >= 3) break;
          lang = twpLang.fixTLanguageCode(lang);
          if (lang && config.targetLanguages.indexOf(lang) === -1) {
            config.targetLanguages.push(lang);
          }
        }

        // then try to use de array defaultTargetLanguages ["en", "es", "de"]
        for (const lang in defaultTargetLanguages) {
          if (config.targetLanguages.length >= 3) break;
          if (
            config.targetLanguages.indexOf(defaultTargetLanguages[lang]) === -1
          ) {
            config.targetLanguages.push(defaultTargetLanguages[lang]);
          }
        }

        // if targetLanguages is bigger than 3 remove the surplus
        while (config.targetLanguages.length > 3) config.targetLanguages.pop();

        /*
        // remove the duplicates languages
        config.targetLanguages = [... new Set(config.targetLanguages)]
        //*
        // then try to use de array defaultTargetLanguages ["en", "es", "de"]
        for (const lang of defaultTargetLanguages) {
          if (config.targetLanguages.length >= 3) break;
          if (config.targetLanguages.indexOf(lang) === -1) {
            config.targetLanguages.push(lang);
          }
        }
        //*/

        // if targetLanguage does not exits in targetLanguages, then set it to targetLanguages[0]
        if (
          !config.targetLanguage ||
          config.targetLanguages.indexOf(config.targetLanguage) === -1
        ) {
          config.targetLanguage = config.targetLanguages[0];
        }

        // if targetLanguageTextTranslation does not exits in targetLanguages, then set it to targetLanguages[0]
        if (
          !config.targetLanguageTextTranslation ||
          config.targetLanguages.indexOf(config.targetLanguageTextTranslation) ===
            -1
        ) {
          config.targetLanguageTextTranslation = config.targetLanguages[0];
        }

        // fix targetLanguages
        config.targetLanguages = config.targetLanguages.map((lang) =>
          twpLang.fixTLanguageCode(lang)
        );
        // fix neverTranslateLangs
        config.neverTranslateLangs = config.neverTranslateLangs.map((lang) =>
          twpLang.fixTLanguageCode(lang)
        );
        // fix alwaysTranslateLangs
        config.alwaysTranslateLangs = config.alwaysTranslateLangs.map((lang) =>
          twpLang.fixTLanguageCode(lang)
        );
        // fix targetLanguage
        config.targetLanguage = twpLang.fixTLanguageCode(config.targetLanguage);
        // fix targetLanguageTextTranslation
        config.targetLanguageTextTranslation = twpLang.fixTLanguageCode(
          config.targetLanguageTextTranslation
        );

        // if targetLanguage does not exits in targetLanguages, then set it to targetLanguages[0]
        if (config.targetLanguages.indexOf(config.targetLanguage) === -1) {
          config.targetLanguage = config.targetLanguages[0];
        }
        // if targetLanguageTextTranslation does not exits in targetLanguages, then set it to targetLanguages[0]
        if (
          config.targetLanguages.indexOf(config.targetLanguageTextTranslation) ===
          -1
        ) {
          config.targetLanguageTextTranslation = config.targetLanguages[0];
        }

        // try to save de keyboard shortcuts in the config
        if (typeof chrome.commands !== "undefined") {
          chrome.commands.getAll((results) => {
            try {
              for (const result of results) {
                config.hotkeys[result.name] = result.shortcut;
              }
              twpConfig.set("hotkeys", config.hotkeys);
            } catch (e) {
              console.error(e);
            } finally {
              readyConfig();
            }
          });
        } else {
          readyConfig();
        }
      });
    });
  });

  function addInArray(configName, value) {
    const array = twpConfig.get(configName);
    if (array.indexOf(value) === -1) {
      array.push(value);
      twpConfig.set(configName, array);
    }
  }

  function addInMap(configName, key, value) {
    let map = twpConfig.get(configName);
    if (typeof map.get(key) === "undefined") {
      map.set(key, value);
      twpConfig.set(configName, map);
    }
  }

  function removeFromArray(configName, value) {
    const array = twpConfig.get(configName);
    const index = array.indexOf(value);
    if (index > -1) {
      array.splice(index, 1);
      twpConfig.set(configName, array);
    }
  }

  function removeFromMap(configName, key) {
    const map = twpConfig.get(configName);
    if (typeof map.get(key) !== "undefined") {
      map.delete(key);
      twpConfig.set(configName, map);
    }
  }

  twpConfig.addSiteToTranslateWhenHovering = function (hostname) {
    addInArray("sitesToTranslateWhenHovering", hostname);
  };

  twpConfig.removeSiteFromTranslateWhenHovering = function (hostname) {
    removeFromArray("sitesToTranslateWhenHovering", hostname);
  };

  twpConfig.addLangToTranslateWhenHovering = function (lang) {
    addInArray("langsToTranslateWhenHovering", lang);
  };

  twpConfig.removeLangFromTranslateWhenHovering = function (lang) {
    removeFromArray("langsToTranslateWhenHovering", lang);
  };

  twpConfig.addSiteToAlwaysTranslate = function (hostname) {
    addInArray("alwaysTranslateSites", hostname);
    removeFromArray("neverTranslateSites", hostname);
  };
  twpConfig.removeSiteFromAlwaysTranslate = function (hostname) {
    removeFromArray("alwaysTranslateSites", hostname);
  };
  twpConfig.addSiteToNeverTranslate = function (hostname) {
    addInArray("neverTranslateSites", hostname);
    removeFromArray("alwaysTranslateSites", hostname);
    removeFromArray("sitesToTranslateWhenHovering", hostname);
  };
  twpConfig.addKeyWordTocustomDictionary = function (key, value) {
    addInMap("customDictionary", key, value);
  };
  twpConfig.removeSiteFromNeverTranslate = function (hostname) {
    removeFromArray("neverTranslateSites", hostname);
  };
  twpConfig.removeKeyWordFromcustomDictionary = function (keyWord) {
    removeFromMap("customDictionary", keyWord);
  };
  twpConfig.addLangToAlwaysTranslate = function (lang, hostname) {
    addInArray("alwaysTranslateLangs", lang);
    removeFromArray("neverTranslateLangs", lang);

    if (hostname) {
      removeFromArray("neverTranslateSites", hostname);
    }
  };
  twpConfig.removeLangFromAlwaysTranslate = function (lang) {
    removeFromArray("alwaysTranslateLangs", lang);
  };
  twpConfig.addLangToNeverTranslate = function (lang, hostname) {
    addInArray("neverTranslateLangs", lang);
    removeFromArray("alwaysTranslateLangs", lang);
    removeFromArray("langsToTranslateWhenHovering", lang);

    if (hostname) {
      removeFromArray("alwaysTranslateSites", hostname);
    }
  };
  twpConfig.removeLangFromNeverTranslate = function (lang) {
    removeFromArray("neverTranslateLangs", lang);
  };

  /**
   * Add a new lang to the targetLanguages and remove the last target language. If the language is already in the targetLanguages then move it to the first position
   * @example
   * addTargetLanguage("de")
   * @param {string} lang - langCode
   * @returns
   */
  function addTargetLanguage(lang) {
    const targetLanguages = twpConfig.get("targetLanguages");
    lang = twpLang.fixTLanguageCode(lang);
    if (!lang) return;

    const index = targetLanguages.indexOf(lang);
    if (index === -1) {
      targetLanguages.unshift(lang);
      targetLanguages.pop();
    } else {
      targetLanguages.splice(index, 1);
      targetLanguages.unshift(lang);
    }

    twpConfig.set("targetLanguages", targetLanguages);
  }

  /**
   * set lang as target language for page translation only (not text translation)
   *
   * if the lang in not in targetLanguages then call addTargetLanguage
   * @example
   * twpConfig.setTargetLanguage("de",  true)
   * @param {string} lang - langCode
   * @param {boolean} forTextToo - also call setTargetLanguageTextTranslation
   * @returns
   */
  twpConfig.setTargetLanguage = function (lang, forTextToo = false) {
    const targetLanguages = twpConfig.get("targetLanguages");
    lang = twpLang.fixTLanguageCode(lang);
    if (!lang) return;

    if (targetLanguages.indexOf(lang) === -1 || forTextToo) {
      addTargetLanguage(lang);
    }

    twpConfig.set("targetLanguage", lang);

    if (forTextToo) {
      twpConfig.setTargetLanguageTextTranslation(lang);
    }
  };

  /**
   * set lang as target language for text translation only (not page translation)
   * @example
   * twpConfig.setTargetLanguage("de")
   * @param {string} lang - langCode
   * @returns
   */
  twpConfig.setTargetLanguageTextTranslation = function (lang) {
    lang = twpLang.fixTLanguageCode(lang);
    if (!lang) return;

    twpConfig.set("targetLanguageTextTranslation", lang);
  };

  /**
   * convert object to map or set if necessary, otherwise return the value itself
   * @example
   * fixObjectType("customDictionary", {})
   * // returns Map
   * fixObjectType("targetLanguages", ["en", "es", "de"])
   * // return ["en", "es", "de"] -- Array
   * @param {string} key
   * @param {*} value
   * @returns {Map | Set | *}
   */
  function fixObjectType(key, value) {
    if (defaultConfig[key] instanceof Map) {
      return new Map(Object.entries(value));
    } else if (defaultConfig[key] instanceof Set) {
      return new Set(value);
    } else {
      return value;
    }
  }

  /**
   * convert map and set to object and array respectively, otherwise return the value itself
   * @example
   * toObjectOrArrayIfTypeIsMapOrSet(new Map())
   * // returns {}
   * toObjectOrArrayIfTypeIsMapOrSet({})
   * // returns {}
   * @param {Map | Set | *} value
   * @returns {Object | Array | *}
   */
  function toObjectOrArrayIfTypeIsMapOrSet(value) {
    if (value instanceof Map) {
      return Object.fromEntries(value);
    } else if (value instanceof Set) {
      return Array.from(value);
    } else {
      return value;
    }
  }

  /**
   * Switch between page translation services that are enabled
   * @returns {string} newServiceName
   */
  twpConfig.swapPageTranslationService = function () {
    const pageTranslationServices = ["google", "bing", "yandex"];
    const pageEnabledServices = twpConfig
      .get("enabledServices")
      .filter((svName) => pageTranslationServices.includes(svName));
    const index = pageEnabledServices.indexOf(
      twpConfig.get("pageTranslatorService")
    );
    if (index !== -1) {
      if (pageEnabledServices[index + 1]) {
        twpConfig.set("pageTranslatorService", pageEnabledServices[index + 1]);
      } else {
        twpConfig.set("pageTranslatorService", pageEnabledServices[0]);
      }
    } else {
      twpConfig.set("pageTranslatorService", pageEnabledServices[0]);
    }
    return twpConfig.get("pageTranslatorService");
  };

  return twpConfig;
})();
