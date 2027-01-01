function detectTabLanguage(tabId, callback) {
  const detectFromText = () => {
    chrome.tabs.sendMessage(
      tabId,
      { action: "detectLanguageUsingTextContent" },
      { frameId: 0 },
      callback
    );
  };

  if (
    (platformInfo.isMobile.any && !platformInfo.isFirefox) ||
    (platformInfo.isDesktop.any && platformInfo.isOpera)
  ) {
    detectFromText();
    return;
  }

  chrome.tabs.detectLanguage(tabId, (result) => {
    checkedLastError();
    if (
      platformInfo.isDesktop.any &&
      platformInfo.isFirefox &&
      (!result || result === "und")
    ) {
      detectFromText();
    } else {
      callback(result);
    }
  });
}
