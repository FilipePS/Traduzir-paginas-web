"use strict";

/**
 * This mark cannot contain words, like <customskipword>12</customskipword>34
 *
 * Google will reorder as <customskipword>1234</customskipword>
 *
 * Under certain circumstances，Google broken the translation, returned startMark0 in some cases
 * */
const startMark = "@%";
const endMark = "#$";
const startMark0 = "@ %";
const endMark0 = "# $";

const bingMarkFrontPart = '<mstrans:dictionary translation="';
const bingMarkSecondPart = '"></mstrans:dictionary>';

let currentIndex;
let compressionMap;

/**
 * ## custom dictionary functional preprocessing
 *
 * ### How to achieve:
 * 1. For Google and Yandex, this feature is not officially supported,
 *    we convert matching keywords to a string of special signs to skip translation,
 *    before sending to the translation engine,
 *    and after the results come back, call `handleCustomWords` to restore the words.
 * 2. For Bing, this feature is officially supported,
 *    we don't need to call `handleCustomWords`, Bing absorb these marks.
 *    And bing does not have the language restrictions in the third point below.
 *
 *  ### Notes:
 *  1. For English words, ignore case when matching.
 *  2. CustomDictionary must be sorted , we want to match the keyword "Spring Boot" first then the keyword "Spring"
 *  3. For the word "app" , We don't want to "Happy" also matched.
 *     So we match only isolated words, by checking the two characters before and after the keyword.
 *     But this will also cause this method to not work for Chinese, Burmese and other languages without spaces.
 * */
function filterKeywordsInText(
  textContext,
  sortedCustomDictionary,
  currentPageTranslatorService
) {
  if (sortedCustomDictionary.size > 0) {
    for (let keyWord of sortedCustomDictionary.keys()) {
      while (true) {
        let index = textContext.toLowerCase().indexOf(keyWord);
        if (index === -1) {
          break;
        } else {
          textContext = removeExtraDelimiter(textContext);
          let previousIndex = index - 1;
          let nextIndex = index + keyWord.length;
          let previousChar =
            previousIndex === -1 ? "\n" : textContext.charAt(previousIndex);
          let nextChar =
            nextIndex === textContext.length
              ? "\n"
              : textContext.charAt(nextIndex);
          let placeholderText = "";
          let keyWordWithCase = textContext.substring(
            index,
            index + keyWord.length
          );
          if (
            isPunctuationOrDelimiter(previousChar) &&
            isPunctuationOrDelimiter(nextChar)
          ) {
            /**
             * Bing's translation engine, officially provides custom dictionary function,
             * so it has its own separate tags.
             * At the same time we add a space before and after the word to make it look a little more comfortable.
             * */
            if (currentPageTranslatorService === "bing") {
              let customValue = sortedCustomDictionary.get(keyWord);
              if (customValue === "") customValue = keyWordWithCase;
              customValue =
                " " +
                customValue.substring(0, 1) +
                "#n%o#" +
                customValue.substring(1) +
                " ";
              placeholderText =
                bingMarkFrontPart + customValue + bingMarkSecondPart;
            } else {
              placeholderText =
                startMark + handleHitKeywords(keyWordWithCase, true) + endMark;
            }
          } else {
            placeholderText = "#n%o#";
            for (let c of Array.from(keyWordWithCase)) {
              placeholderText += c;
              placeholderText += "#n%o#";
            }
          }
          let frontPart = textContext.substring(0, index);
          let backPart = textContext.substring(index + keyWord.length);
          textContext = frontPart + placeholderText + backPart;
        }
      }
      textContext = textContext.replaceAll("#n%o#", "");
    }
  }
  return textContext;
}

/**
 *  handle the keywords in translatedText, replace it if there is a custom replacement value.
 *  When encountering Google Translate reordering, the original text contains our mark, etc.
 *  we will catch these exceptions and call the text translation method to retranslate this section.
 *
 * Note:
 *  1. Bing's translation engine has its own separate tags,and the engine digests these tags internally,
 *  we don't need to call the method below.
 **/
async function handleCustomWords(
  translated,
  originalText,
  customDictionary,
  currentPageTranslatorService,
  currentSourceLanguage,
  currentTargetLanguage
) {
  try {
    if (customDictionary.size > 0 && currentPageTranslatorService !== "bing") {
      // If the translation is a single word and exists in the dictionary, return it directly
      let customValue = customDictionary.get(originalText.trim());
      if (customValue) return customValue;

      translated = removeExtraDelimiter(translated);
      translated = translated.replaceAll(startMark0, startMark);
      translated = translated.replaceAll(endMark0, endMark);

      while (true) {
        let startIndex = translated.indexOf(startMark);
        let endIndex = translated.indexOf(endMark);
        if (startIndex === -1 && endIndex === -1) {
          break;
        } else {
          let placeholderText = translated.substring(
            startIndex + startMark.length,
            endIndex
          );
          // At this point placeholderText is actually currentIndex , the real value is in compressionMap
          let keyWord = handleHitKeywords(placeholderText, false);
          if (keyWord === "undefined") {
            throw new Error("undefined");
          }
          let frontPart = translated.substring(0, startIndex);
          let backPart = translated.substring(endIndex + endMark.length);
          let customValue = customDictionary.get(keyWord.toLowerCase());
          customValue = customValue === "" ? keyWord : customValue;
          // Highlight custom words, make it have a space before and after it
          frontPart = isPunctuationOrDelimiter(
            frontPart.charAt(frontPart.length - 1)
          )
            ? frontPart
            : frontPart + " ";
          backPart = isPunctuationOrDelimiter(backPart.charAt(0))
            ? backPart
            : " " + backPart;
          translated = frontPart + customValue + backPart;
        }
      }
    }
  } catch (e) {
    return await backgroundTranslateSingleText(
      currentPageTranslatorService,
      currentSourceLanguage,
      currentTargetLanguage,
      originalText
    );
  }

  return translated;
}

/**
 *
 * True : Store the keyword in the Map and return the index
 *
 * False : Extract keywords by index
 * */
function handleHitKeywords(value, mode) {
  if (mode) {
    if (currentIndex === undefined) {
      currentIndex = 1;
      compressionMap = new Map();
      compressionMap.set(currentIndex, value);
    } else {
      compressionMap.set(++currentIndex, value);
    }
    return String(currentIndex);
  } else {
    return String(compressionMap.get(Number(value)));
  }
}

/**
 * any kind of punctuation character (including international e.g. Chinese and Spanish punctuation), and spaces, newlines
 *
 * source: https://github.com/slevithan/xregexp/blob/41f4cd3fc0a8540c3c71969a0f81d1f00e9056a9/src/addons/unicode/unicode-categories.js#L142
 *
 * note: XRegExp unicode output taken from http://jsbin.com/uFiNeDOn/3/edit?js,console (see chrome console.log), then converted back to JS escaped unicode here http://rishida.net/tools/conversion/, then tested on http://regexpal.com/
 *
 * suggested by: https://stackoverflow.com/a/7578937
 *
 * added: extra characters like "$", "\uFFE5" [yen symbol], "^", "+", "=" which are not consider punctuation in the XRegExp regex (they are currency or mathmatical characters)
 *
 * added: Chinese Punctuation: \u3002|\uff1f|\uff01|\uff0c|\u3001|\uff1b|\uff1a|\u201c|\u201d|\u2018|\u2019|\uff08|\uff09|\u300a|\u300b|\u3010|\u3011|\u007e
 *
 * added: special html space symbol: &nbsp; &ensp; &emsp; &thinsp; &zwnj; &zwj; -> \u00A0|\u2002|\u2003|\u2009|\u200C|\u200D
 * @see https://stackoverflow.com/a/21396529/19616126
 * */
function isPunctuationOrDelimiter(str) {
  if (typeof str !== "string") return false;
  if (str === "\n" || str === " ") return true;
  const regex =
    /[\$\uFFE5\^\+=`~<>{}\[\]|\u00A0|\u2002|\u2003|\u2009|\u200C|\u200D|\u3002|\uff1f|\uff01|\uff0c|\u3001|\uff1b|\uff1a|\u201c|\u201d|\u2018|\u2019|\uff08|\uff09|\u300a|\u300b|\u3010|\u3011|\u007e!-#%-\x2A,-/:;\x3F@\x5B-\x5D_\x7B}\u00A1\u00A7\u00AB\u00B6\u00B7\u00BB\u00BF\u037E\u0387\u055A-\u055F\u0589\u058A\u05BE\u05C0\u05C3\u05C6\u05F3\u05F4\u0609\u060A\u060C\u060D\u061B\u061E\u061F\u066A-\u066D\u06D4\u0700-\u070D\u07F7-\u07F9\u0830-\u083E\u085E\u0964\u0965\u0970\u0AF0\u0DF4\u0E4F\u0E5A\u0E5B\u0F04-\u0F12\u0F14\u0F3A-\u0F3D\u0F85\u0FD0-\u0FD4\u0FD9\u0FDA\u104A-\u104F\u10FB\u1360-\u1368\u1400\u166D\u166E\u169B\u169C\u16EB-\u16ED\u1735\u1736\u17D4-\u17D6\u17D8-\u17DA\u1800-\u180A\u1944\u1945\u1A1E\u1A1F\u1AA0-\u1AA6\u1AA8-\u1AAD\u1B5A-\u1B60\u1BFC-\u1BFF\u1C3B-\u1C3F\u1C7E\u1C7F\u1CC0-\u1CC7\u1CD3\u2010-\u2027\u2030-\u2043\u2045-\u2051\u2053-\u205E\u207D\u207E\u208D\u208E\u2329\u232A\u2768-\u2775\u27C5\u27C6\u27E6-\u27EF\u2983-\u2998\u29D8-\u29DB\u29FC\u29FD\u2CF9-\u2CFC\u2CFE\u2CFF\u2D70\u2E00-\u2E2E\u2E30-\u2E3B\u3001-\u3003\u3008-\u3011\u3014-\u301F\u3030\u303D\u30A0\u30FB\uA4FE\uA4FF\uA60D-\uA60F\uA673\uA67E\uA6F2-\uA6F7\uA874-\uA877\uA8CE\uA8CF\uA8F8-\uA8FA\uA92E\uA92F\uA95F\uA9C1-\uA9CD\uA9DE\uA9DF\uAA5C-\uAA5F\uAADE\uAADF\uAAF0\uAAF1\uABEB\uFD3E\uFD3F\uFE10-\uFE19\uFE30-\uFE52\uFE54-\uFE61\uFE63\uFE68\uFE6A\uFE6B\uFF01-\uFF03\uFF05-\uFF0A\uFF0C-\uFF0F\uFF1A\uFF1B\uFF1F\uFF20\uFF3B-\uFF3D\uFF3F\uFF5B\uFF5D\uFF5F-\uFF65]+/g;
  return regex.test(str);
}

/**
 * get a sorted dictionary
 * */
function sortDictionary(customDictionary) {
  return new Map(
    [...customDictionary.entries()].sort(
      (a, b) => String(b[0]).length - String(a[0]).length
    )
  );
}

/**
 * Remove useless newlines, spaces inside, which may affect our semantics
 * */
function removeExtraDelimiter(textContext) {
  textContext = textContext.replaceAll("\n", " ");
  textContext = textContext.replace(/  +/g, " ");
  return textContext;
}

function backgroundTranslateHTML(
  translationService,
  sourceLanguage,
  targetLanguage,
  sourceArray2d,
  dontSortResults,
  retryFailedTranslation = false,
  validateOriginal = false
) {
  return new Promise((resolve, reject) => {
    chrome.runtime.sendMessage(
      {
        action: "translateHTML",
        translationService,
        sourceLanguage,
        targetLanguage,
        sourceArray2d,
        dontSortResults,
        retryFailedTranslation,
        validateOriginal,
      },
      (response) => {
        checkedLastError();
        resolve(response);
      }
    );
  });
}

function backgroundTranslateText(
  translationService,
  sourceLanguage,
  targetLanguage,
  sourceArray
) {
  return new Promise((resolve, reject) => {
    chrome.runtime.sendMessage(
      {
        action: "translateText",
        translationService,
        sourceLanguage,
        targetLanguage,
        sourceArray,
      },
      (response) => {
        checkedLastError();
        resolve(response);
      }
    );
  });
}

function backgroundTranslateSingleText(
  translationService,
  sourceLanguage,
  targetLanguage,
  source
) {
  return new Promise((resolve, reject) => {
    chrome.runtime.sendMessage(
      {
        action: "translateSingleText",
        translationService,
        sourceLanguage,
        targetLanguage,
        source,
      },
      (response) => {
        checkedLastError();
        resolve(response);
      }
    );
  });
}

var pageTranslator = {};

function getTabHostName() {
  return new Promise((resolve) =>
    chrome.runtime.sendMessage({ action: "getTabHostName" }, (result) => {
      checkedLastError();
      resolve(result);
    })
  );
}

Promise.all([twpConfig.onReady(), getTabHostName()]).then(function (_) {
  const tabHostName = _[1];
  // "sup" não será traduzido https://github.com/FilipePS/Traduzir-paginas-web/issues/647
  /* prettier-ignore */
  const htmlTagsInlineText = ["#text", "a", "abbr", "acronym", "b", "bdo", "big", "cite", "dfn", "em", "i", "label", "q", "s", "small", "span", "strong", "sub", /*"sup",*/ "u", "tt", "var"];
  /* prettier-ignore */
  const htmlTagsInlineIgnore = ["br", "code", "kbd", "wbr"]; // and input if type is submit or button, and <pre> depending on settings
  /* prettier-ignore */
  const htmlTagsNoTranslate = ["title", "script", "style", "textarea", "svg", "template",
  "math", "mjx-container", "tex-math" // https://github.com/FilipePS/Traduzir-paginas-web/issues/704
  ];

  if (location.hostname === "pdf.translatewebpages.org") {
    const index = htmlTagsInlineText.indexOf("span");
    if (index !== -1) {
      htmlTagsInlineText.splice(index, 1);
    }
  }

  // https://github.com/FilipePS/Traduzir-paginas-web/issues/609
  if (
    twpConfig.get("translateTag_pre") !== "yes" &&
    !(
      document.body.childElementCount === 1 &&
      document.body.firstChild.nodeName.toLocaleLowerCase() === "pre"
    )
  ) {
    htmlTagsInlineIgnore.push("pre");
  }
  twpConfig.onChanged((name, newvalue) => {
    switch (name) {
      case "translateTag_pre":
        const index = htmlTagsInlineIgnore.indexOf("pre");
        if (index !== -1) {
          htmlTagsInlineIgnore.splice(index, 1);
        }
        if (
          newvalue !== "yes" &&
          !(
            document.body.childElementCount === 1 &&
            document.body.firstChild.nodeName.toLocaleLowerCase() === "pre"
          )
        ) {
          htmlTagsInlineIgnore.push("pre");
        }
        break;
      case "dontSortResults":
        dontSortResults = newvalue == "yes" ? true : false;
        break;
    }
  });

  //TODO FOO
  if (
    twpConfig.get("useOldPopup") == "yes" ||
    twpConfig.get("popupPanelSection") <= 1
  ) {
    twpConfig.set("targetLanguage", twpConfig.get("targetLanguages")[0]);
  }

  // Pieces are a set of nodes separated by inline tags that form a sentence or paragraph.
  let piecesToTranslate = [];
  let originalTabLanguage = "und";
  let currentPageLanguage = "und";
  let pageLanguageState = "original";
  let currentSourceLanguage = "auto";
  let currentTargetLanguage = twpConfig.get("targetLanguage");
  let currentPageTranslatorService = twpConfig.get("pageTranslatorService");
  let customDictionary = sortDictionary(twpConfig.get("customDictionary"));
  let dontSortResults =
    twpConfig.get("dontSortResults") == "yes" ? true : false;

  let fooCount = 0;
  let manuallyRestored = false;
  let retryInitialLanguageDetection = () => {};

  let originalPageTitle;

  let attributesToTranslate = [];

  let translateNewNodesTimerHandler;
  let newNodes = [];
  let removedNodes = [];

  let nodesToRestore = [];

  function translateNewNodes() {
    try {
      newNodes.forEach((nn) => {
        if (removedNodes.indexOf(nn) != -1 || twitterTranslator.getPost(nn)) return;

        let newPiecesToTranslate = getPiecesToTranslate(nn);

        for (const i in newPiecesToTranslate) {
          const newNodes = newPiecesToTranslate[i].nodes;
          let finded = false;

          for (const ntt of piecesToTranslate) {
            if (ntt.nodes.some((n1) => newNodes.some((n2) => n1 === n2))) {
              finded = true;
            }
          }

          if (!finded) {
            piecesToTranslate.push(newPiecesToTranslate[i]);
          }
        }
      });
    } catch (e) {
      console.error(e);
    } finally {
      newNodes = [];
      removedNodes = [];
    }
  }

  const mutationObserver = new MutationObserver(function (mutations) {
    const piecesToTranslate = [];

    mutations.forEach((mutation) => {
      // X posts have a dedicated observer which also handles reused text nodes.
      if (twitterTranslator.getPost(mutation.target)) return;
      mutation.addedNodes.forEach((addedNode) => {
        const nodeName = addedNode.nodeName.toLowerCase();
        if (!isNoTranslateNode(addedNode)) {
          if (htmlTagsInlineText.indexOf(nodeName) == -1) {
            if (htmlTagsInlineIgnore.indexOf(nodeName) == -1) {
              piecesToTranslate.push(addedNode);
            }
          }
        }
      });

      mutation.removedNodes.forEach((removedNode) => {
        removedNodes.push(removedNode);
      });
    });

    piecesToTranslate.forEach((ptt) => {
      if (newNodes.indexOf(ptt) == -1) {
        newNodes.push(ptt);
      }
    });
  });

  function enableMutatinObserver() {
    disableMutatinObserver();

    if (twpConfig.get("translateDynamicallyCreatedContent") == "yes") {
      translateNewNodesTimerHandler = setInterval(translateNewNodes, 2000);
      mutationObserver.observe(document.body, {
        childList: true,
        subtree: true,
      });
    }
  }

  function disableMutatinObserver() {
    clearInterval(translateNewNodesTimerHandler);
    newNodes = [];
    removedNodes = [];
    mutationObserver.disconnect();
    mutationObserver.takeRecords();
  }

  let pageIsVisible = document.visibilityState == "visible";

  // The observer is deliberately paused in hidden tabs. Recover content
  // created during that pause once, when the user returns, without changing
  // the normal two-second collection interval.
  function recoverContentAfterTabReturn() {
    const restoredNodes = new Map(nodesToRestore.map((info) => [info.node, info]));
    const knownNodes = new Set();
    function remember(node) {
      knownNodes.add(node);
      // Hover-original mode replaces a Text node with a font element. Its
      // children must count as translated too when rescanning the document.
      if (node.nodeType === 1) {
        const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
        while (walker.nextNode()) knownNodes.add(walker.currentNode);
      }
    }
    piecesToTranslate.forEach((piece) => {
      if (piece.obsolete) return;
      if (piece.retrySource && !piece.retrySource.every(({ node, text }) => node.isConnected && node.textContent === text)) {
        piece.obsolete = true;
        return;
      }
      if (piece.pendingSource) {
        if (!piece.pendingSource.every(({ node, text }) => node.isConnected && node.textContent === text)) {
          piece.obsolete = true;
          return;
        }
        piece.nodes.forEach(remember);
        return;
      }
      piece.nodes.forEach((node) => {
        if (!node.isConnected) return;
        const previous = restoredNodes.get(node);
        if ((!piece.isTranslated && !previous) ||
            (previous && node.textContent === previous.translatedText)) remember(node);
      });
    });
    for (const piece of getPiecesToTranslate(document.body)) {
      piece.nodes = piece.nodes.filter((node) => !knownNodes.has(node));
      if (piece.nodes.length) {
        piecesToTranslate.push(piece);
        piece.nodes.forEach(remember);
      }
    }
    translationRoutine();
  }
  // isto faz com que partes do youtube não sejam traduzidas
  // new IntersectionObserver(entries => {
  //         if (entries[0].isIntersecting && document.visibilityState == "visible") {
  //             pageIsVisible = true
  //         } else {
  //             pageIsVisible = false
  //         }

  //         if (pageIsVisible && pageLanguageState === "translated") {
  //             enableMutatinObserver()
  //         } else {
  //             disableMutatinObserver()
  //         }
  //     }, {
  //         root: null
  //     })
  //     .observe(document.body)

  const handleVisibilityChange = function () {
    const wasVisible = pageIsVisible;
    if (document.visibilityState == "visible") {
      pageIsVisible = true;
    } else {
      pageIsVisible = false;
    }

    if (pageIsVisible && pageLanguageState === "translated") {
      enableMutatinObserver();
      if (!wasVisible) {
        if (twpConfig.get("translateDynamicallyCreatedContent") === "yes") {
          recoverContentAfterTabReturn();
        } else {
          translationRoutine();
        }
      }
    } else {
      disableMutatinObserver();
      if (pageIsVisible && !wasVisible && alreadyGotTheLanguage &&
          originalTabLanguage === "und" && !manuallyRestored &&
          (twpConfig.get("alwaysTranslateLangs").length ||
           twpConfig.get("alwaysTranslateSites").includes(tabHostName))) {
        retryInitialLanguageDetection();
      }
    }
  };
  document.addEventListener("visibilitychange", handleVisibilityChange, false);

  /**
   *
   * @param {HTMLElement} node
   * @returns
   */
  function isNoTranslateNode(node) {
    const nodeName = node.nodeName.toLowerCase();
    const index = htmlTagsNoTranslate.indexOf(nodeName);

    //https://github.com/FilipePS/Traduzir-paginas-web/issues/704
    if (nodeName === "span" && node.classList.contains("mjx-chtml")) {
      return true;
    } else if (index === -1) {
      return false;
    } else {
      // https://github.com/FilipePS/Traduzir-paginas-web/issues/654
      if (
        nodeName === "script" &&
        node.getAttribute("data-spotim-module") === "spotim-launcher" &&
        [...node.childNodes].find((node) => node.nodeType === 1)
      ) {
        return false;
      } else {
        return true;
      }
    }
  }

  const protectRedditNames = /(^|\.)reddit\.com$/.test(location.hostname);
  const protectXNames = twitterTranslator.isTwitter;

  // Follow explicit metadata through open shadow roots, without observers or
  // whole-page name guessing. This also works when collection starts at a
  // dynamically inserted Text node rather than its metadata container.
  function closestIdentityElement(element, selector) {
    while (element) {
      const match = element.closest(selector);
      if (match) return match;
      element = element.getRootNode().host || null;
    }
    return null;
  }

  function isAddressText(text) {
    return /^(?:https?:\/\/|www\.)[^\s<>]+$/i.test(text) ||
      /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(text);
  }

  function isNumericCounterText(text) {
    return /^[+\-−]?\d+(?:[.,\u00a0\u202f ]\d+)*(?:\s*[kmb])?$/i.test(text);
  }

  function isProtectedIdentityText(node) {
    const element = node.nodeType === 1 ? node : (node.parentElement || node.getRootNode().host);
    const text = (node.textContent || "").trim();
    if (!element || !text) return false;
    if (protectXNames && twitterTranslator.isPostControl?.(node)) return true;
    // Preserve Reddit's standalone numeric labels, including UI counters.
    // Keep their precision, separators and K/M/B suffixes exactly as rendered.
    // Whole-node matching leaves prose and adjacent button labels translatable.
    if (protectRedditNames) {
      if (isNumericCounterText(text)) return true;
      const counter = closestIdentityElement(element, "faceplate-number");
      if (counter && isNumericCounterText(counter.textContent.trim())) return true;
    }
    // Keep compact time labels verbatim; only complete labels are translated.
    // Match the whole Text node so a duration inside prose never excludes it.
    if (/^\d+(?:[.,]\d+)?\s*(?:s|sec|secs|min|mins|m|h|hr|hrs|d|w|wk|wks|mo|mos|y|yr|yrs)\.?$/i.test(text)) return true;
    // Written-out time labels remain translatable, even beside an author's name.
    if (closestIdentityElement(element, "time, faceplate-timeago")) return false;
    // Some author widgets put the relative time in an ordinary inline span.
    if (/\b\d+(?:\.\d+)?\s+(?:seconds?|minutes?|hours?|days?|weeks?|months?|years?)\s+ago\b/i.test(text)) return false;
    if (isAddressText(text) || /^@[\p{L}\p{N}_][\p{L}\p{N}_.@-]*$/u.test(text)) return true;

    const name = closestIdentityElement(element, '[itemprop~="name"]');
    if (name) {
      const owner = closestIdentityElement(name, "[itemscope]");
      if (closestIdentityElement(name, '[itemprop~="author"], [itemprop~="creator"]') ||
          owner?.matches('[itemtype~="https://schema.org/Person"], [itemtype~="http://schema.org/Person"], [itemtype~="https://schema.org/Organization"], [itemtype~="http://schema.org/Organization"]')) return true;
    }
    const author = closestIdentityElement(element, 'a[rel~="author"], [itemprop~="author"], [itemprop~="creator"]');
    if (author && !author.querySelector('[itemprop~="name"], p, article, section, time, button, [itemprop~="description"]') &&
        Math.max(author.textContent.trim().length, text.length) <= 100) return true;

    if (protectXNames && closestIdentityElement(element, '[data-testid="UserName"]')) return true;
    const anchor = closestIdentityElement(element, "a[href]");
    if (!anchor) return false;
    if (isAddressText(anchor.textContent.trim())) return true;
    let url;
    try { url = new URL(anchor.getAttribute("href"), anchor.baseURI); }
    catch (_) { return false; }
    if (!/^https?:$/.test(url.protocol)) return false;
    const label = anchor.textContent.trim();
    const address = url.host + url.pathname + url.search + url.hash;
    if (label.replace(/\/$/, "") === address.replace(/\/$/, "")) return true;

    if (protectRedditNames && /(^|\.)reddit\.com$/.test(url.hostname)) {
      const path = url.pathname.match(/^\/(r|u|user)\/([A-Za-z0-9_-]+)\/?$/i);
      if (path) {
        const prefix = path[1].toLowerCase() === "r" ? "r" : "u";
        const value = text.toLowerCase();
        const full = label.toLowerCase();
        const user = path[2].toLowerCase();
        return value === user || value === prefix + "/" || value === prefix + "/" + user ||
          value === "user/" + user || full === prefix + "/" + user || full === user;
      }
    }
    if (protectXNames && /(^|\.)(x|twitter)\.com$/.test(url.hostname)) {
      const profile = url.pathname.match(/^\/([A-Za-z0-9_]{1,15})\/?$/);
      if (profile && closestIdentityElement(anchor, '[data-testid="User-Name"], [data-testid="UserCell"]') && label.length <= 100) return true;
    }
    // Preserve the existing X post-link workaround, while allowing timestamps
    // and ordinary link labels outside post text to be translated.
    return protectXNames && (!!twitterTranslator.getPost(anchor) ||
      !!closestIdentityElement(anchor, twitterTranslator.postSelector || '[data-testid="tweetText"]'));
  }

  function getPiecesToTranslate(root = document.documentElement, includeTwitterPost = false) {
    const piecesToTranslate = [
      {
        isTranslated: false,
        parentElement: null,
        topElement: null,
        bottomElement: null,
        nodes: [],
      },
    ];
    let index = 0;
    let currentParagraphSize = 0;

    const getAllNodes = function (
      node,
      lastHTMLElement = null,
      lastSelectOrDataListElement = null
    ) {
      if (node.nodeType == 1 || node.nodeType == 11) {
        if (node.nodeType == 11) {
          lastHTMLElement = node.host;
          lastSelectOrDataListElement = null;
        } else if (node.nodeType == 1) {
          lastHTMLElement = node;
          const nodeName = node.nodeName.toLowerCase();

          if (nodeName === "select" || nodeName === "datalist")
            lastSelectOrDataListElement = node;

          if (
            ((!includeTwitterPost || node !== root) && twitterTranslator.getPost(node) === node) ||
            htmlTagsInlineIgnore.indexOf(nodeName) !== -1 ||
            isNoTranslateNode(node) ||
            node.classList.contains("notranslate") ||
            node.getAttribute("translate") === "no" ||
            node.isContentEditable ||
            node.classList.contains("CodeMirror") || // https://www.w3schools.com/html/tryit.asp
            node.classList.contains("material-icons") || // https://github.com/FilipePS/Traduzir-paginas-web/issues/481
            node.classList.contains("material-symbols-outlined") ||
            nodeName.startsWith("br-") || // https://github.com/FilipePS/Traduzir-paginas-web/issues/627
            node.getAttribute("id") === "branch-select-menu" // https://github.com/FilipePS/Traduzir-paginas-web/issues/570
          ) {
            if (piecesToTranslate[index].nodes.length > 0) {
              currentParagraphSize = 0;
              piecesToTranslate[index].bottomElement = lastHTMLElement;
              piecesToTranslate.push({
                isTranslated: false,
                parentElement: null,
                topElement: null,
                bottomElement: null,
                nodes: [],
              });
              index++;
            }
            return;
          }
        }

        function getAllChilds(childNodes) {
          Array.from(childNodes).forEach((_node) => {
            const nodeName = _node.nodeName.toLowerCase();

            if (_node.nodeType == 1) {
              lastHTMLElement = _node;
              if (nodeName === "select" || nodeName === "datalist")
                lastSelectOrDataListElement = _node;
            }

            if (htmlTagsInlineText.indexOf(nodeName) == -1) {
              if (piecesToTranslate[index].nodes.length > 0) {
                currentParagraphSize = 0;
                piecesToTranslate[index].bottomElement = lastHTMLElement;
                piecesToTranslate.push({
                  isTranslated: false,
                  parentElement: null,
                  topElement: null,
                  bottomElement: null,
                  nodes: [],
                });
                index++;
              }

              getAllNodes(_node, lastHTMLElement, lastSelectOrDataListElement);

              if (piecesToTranslate[index].nodes.length > 0) {
                currentParagraphSize = 0;
                piecesToTranslate[index].bottomElement = lastHTMLElement;
                piecesToTranslate.push({
                  isTranslated: false,
                  parentElement: null,
                  topElement: null,
                  bottomElement: null,
                  nodes: [],
                });
                index++;
              }
            } else {
              getAllNodes(_node, lastHTMLElement, lastSelectOrDataListElement);
            }
          });
        }

        getAllChilds(node.childNodes);
        if (!piecesToTranslate[index].bottomElement) {
          piecesToTranslate[index].bottomElement = node;
        }
        if (node.shadowRoot) {
          getAllChilds(node.shadowRoot.childNodes);
          if (!piecesToTranslate[index].bottomElement) {
            piecesToTranslate[index].bottomElement = node;
          }
        }
      } else if (node.nodeType == 3) {
        if (isProtectedIdentityText(node)) {
          if (piecesToTranslate[index].nodes.length) {
            currentParagraphSize = 0;
            piecesToTranslate[index].bottomElement = node.parentElement;
            piecesToTranslate.push({ isTranslated: false, parentElement: null,
              topElement: null, bottomElement: null, nodes: [] });
            index++;
          }
          return;
        }
        if (node.textContent.trim().length > 0) {
          if (!piecesToTranslate[index].parentElement) {
            if (
              node &&
              node.parentNode &&
              node.parentNode.nodeName.toLowerCase() === "option" &&
              lastSelectOrDataListElement
            ) {
              piecesToTranslate[index].parentElement =
                lastSelectOrDataListElement;
              piecesToTranslate[index].bottomElement =
                lastSelectOrDataListElement;
              piecesToTranslate[index].topElement = lastSelectOrDataListElement;
            } else {
              let temp = node.parentNode;
              const nodeName = temp.nodeName.toLowerCase();
              while (
                temp &&
                temp != root &&
                (htmlTagsInlineText.indexOf(nodeName) != -1 ||
                  htmlTagsInlineIgnore.indexOf(nodeName) != -1)
              ) {
                temp = temp.parentNode;
              }
              if (temp && temp.nodeType === 11) {
                temp = temp.host;
              }
              piecesToTranslate[index].parentElement = temp;
            }
          }
          if (!piecesToTranslate[index].topElement) {
            piecesToTranslate[index].topElement = lastHTMLElement;
          }
          if (currentParagraphSize > 1000) {
            currentParagraphSize = 0;
            piecesToTranslate[index].bottomElement = lastHTMLElement;
            const pieceInfo = {
              isTranslated: false,
              parentElement: null,
              topElement: lastHTMLElement,
              bottomElement: null,
              nodes: [],
            };
            pieceInfo.parentElement = piecesToTranslate[index].parentElement;
            piecesToTranslate.push(pieceInfo);
            index++;
          }
          currentParagraphSize += node.textContent.length;
          piecesToTranslate[index].nodes.push(node);
          piecesToTranslate[index].bottomElement = null;
        }
      }
    };
    getAllNodes(root);

    if (
      piecesToTranslate.length > 0 &&
      piecesToTranslate[piecesToTranslate.length - 1].nodes.length == 0
    ) {
      piecesToTranslate.pop();
    }

    return piecesToTranslate;
  }

  function getAttributesToTranslate(root = document.body) {
    const attributesToTranslate = [];

    const placeholdersElements = root.querySelectorAll(
      "input[placeholder], textarea[placeholder]"
    );
    const altElements = root.querySelectorAll(
      'area[alt], img[alt], input[type="image"][alt]'
    );
    const valueElements = root.querySelectorAll(
      'input[type="button"], input[type="submit"], input[type="reset"]'
    );
    const titleElements = root.querySelectorAll("body [title]");

    function hasNoTranslate(elem) {
      if (
        elem &&
        (elem.classList.contains("notranslate") ||
          elem.getAttribute("translate") === "no")
      ) {
        return true;
      }
    }

    placeholdersElements.forEach((e) => {
      if (hasNoTranslate(e)) return;

      const txt = e.getAttribute("placeholder");
      if (txt && txt.trim()) {
        attributesToTranslate.push({
          node: e,
          original: txt,
          attrName: "placeholder",
        });
      }
    });

    altElements.forEach((e) => {
      if (hasNoTranslate(e)) return;

      const txt = e.getAttribute("alt");
      if (txt && txt.trim()) {
        attributesToTranslate.push({
          node: e,
          original: txt,
          attrName: "alt",
        });
      }
    });

    valueElements.forEach((e) => {
      if (hasNoTranslate(e)) return;

      const txt = e.getAttribute("value");
      if (e.type == "submit" && !txt) {
        attributesToTranslate.push({
          node: e,
          original: "Submit Query",
          attrName: "value",
        });
      } else if (e.type == "reset" && !txt) {
        attributesToTranslate.push({
          node: e,
          original: "Reset",
          attrName: "value",
        });
      } else if (txt && txt.trim()) {
        attributesToTranslate.push({
          node: e,
          original: txt,
          attrName: "value",
        });
      }
    });

    titleElements.forEach((e) => {
      if (hasNoTranslate(e)) return;

      const txt = e.getAttribute("title");
      if (txt && txt.trim()) {
        attributesToTranslate.push({
          node: e,
          original: txt,
          attrName: "title",
        });
      }
    });

    return attributesToTranslate;
  }

  // encapsular o texto faz com que do video suma
  // ao utilizar função como Pai.removeChild(filho)
  // pode ser gerado um erro ao encapsular
  function encapsulateTextNode(node) {
    const fontNode = document.createElement("font");
    fontNode.setAttribute("style", "vertical-align: inherit;");
    fontNode.textContent = node.textContent;

    node.replaceWith(fontNode);

    return fontNode;
  }

  function translateTextContent(node, parentNode, text, toRestore) {
    toRestore.translatedText = text;
    twitterTranslator.updatePollLabels?.(parentNode, toRestore.originalText, text);

    if (location.hostname === "pdf.translatewebpages.org") {
      if (
        parentNode &&
        parentNode.nodeName.toLowerCase() === "span" &&
        parentNode.getAttribute("role") === "presentation"
      ) {
        const oldClientWidth = node.parentNode.clientWidth;
        node.textContent = text;
        const newClientWidth = node.parentNode.clientWidth;
        const transformMatch = parentNode.style.transform.match(
          /[0-9]+[\.]{1,1}[0-9]*/
        );
        const currentScaleX = transformMatch
          ? parseFloat(transformMatch[0])
          : 1.0;
        toRestore.originalScale = currentScaleX;
        parentNode.style.transform = `scaleX(${
          currentScaleX *
          Math.min(currentScaleX, oldClientWidth / newClientWidth)
        })`;
      } else {
        node.textContent = text;
      }
    } else {
      node.textContent = text;
    }
  }

  function translateResults(piecesToTranslateNow, results) {
    const translationGeneration = fooCount;
    if (dontSortResults) {
      for (let i = 0; i < results.length; i++) {
        for (let j = 0; j < results[i].length; j++) {
          if (piecesToTranslateNow[i].nodes[j]) {
            const nodes = piecesToTranslateNow[i].nodes;
            if (isProtectedIdentityText(nodes[j])) continue;
            let translated = results[i][j] + " ";
            // In some case, results items count is over original node count
            // Rest results append to last node
            if (
              piecesToTranslateNow[i].nodes.length - 1 === j &&
              results[i].length > j
            ) {
              const restResults = results[i].slice(j + 1);
              translated += restResults.join(" ");
            }

            const originalTextNode = nodes[j];
            const parentNode = nodes[j].parentNode;
            if (showOriginal.isEnabled) {
              nodes[j] = encapsulateTextNode(nodes[j]);
              showOriginal.add(nodes[j]);
            }

            const toRestore = {
              node: nodes[j],
              original: originalTextNode,
              originalText: originalTextNode.textContent,
              translatedText: translated,
              originalScale: null,
              parentNode,
            };
            nodesToRestore.push(toRestore);

            const originalText = originalTextNode.textContent;
            const expectedText = nodes[j].textContent;
            handleCustomWords(
              translated,
              nodes[j].textContent,
              customDictionary,
              currentPageTranslatorService,
              currentSourceLanguage,
              currentTargetLanguage
            ).then((results) => {
              // results = `${originalText.match(/^\s*/)[0]}${results.trim()}${
              //   originalText.match(/\s*$/)[0]
              // }`;
              if (pageLanguageState === "translated" && fooCount === translationGeneration &&
                  nodes[j].isConnected && nodes[j].textContent === expectedText &&
                  !isProtectedIdentityText(nodes[j])) {
                translateTextContent(nodes[j], parentNode, results, toRestore);
              }
            });
          }
        }
      }
    } else {
      for (const i in piecesToTranslateNow) {
        for (const j in piecesToTranslateNow[i].nodes) {
          if (results[i][j]) {
            const nodes = piecesToTranslateNow[i].nodes;
            if (isProtectedIdentityText(nodes[j])) continue;
            const translated = results[i][j] + " ";

            const originalTextNode = nodes[j];
            const parentNode = nodes[j].parentNode;
            if (showOriginal.isEnabled) {
              nodes[j] = encapsulateTextNode(nodes[j]);
              showOriginal.add(nodes[j]);
            }

            const toRestore = {
              node: nodes[j],
              original: originalTextNode,
              originalText: originalTextNode.textContent,
              translatedText: translated,
              parentNode,
            };
            nodesToRestore.push(toRestore);

            const originalText = originalTextNode.textContent;
            const expectedText = nodes[j].textContent;
            handleCustomWords(
              translated,
              nodes[j].textContent,
              customDictionary,
              currentPageTranslatorService,
              currentSourceLanguage,
              currentTargetLanguage
            ).then((results) => {
              // results = `${originalText.match(/^\s*/)[0]}${results.trim()}${
              //   originalText.match(/\s*$/)[0]
              // }`;
              if (pageLanguageState === "translated" && fooCount === translationGeneration &&
                  nodes[j].isConnected && nodes[j].textContent === expectedText &&
                  !isProtectedIdentityText(nodes[j])) {
                translateTextContent(nodes[j], parentNode, results, toRestore);
              }
            });
          }
        }
      }
    }

    mutationObserver.takeRecords();
  }

  function translateAttributes(attributesToTranslateNow, results) {
    for (const i in attributesToTranslateNow) {
      const ati = attributesToTranslateNow[i];
      ati.node.setAttribute(ati.attrName, results[i]);
    }
  }

  // Shared by ordinary page blocks and the existing X helper. Initial
  // requests keep their current batching; only recovery occupies these slots.
  let googleRecoveriesInFlight = 0;
  function acquireGoogleRecovery() {
    if (googleRecoveriesInFlight >= 2) return null;
    googleRecoveriesInFlight++;
    let released = false;
    return () => {
      if (!released) {
        released = true;
        googleRecoveriesInFlight--;
      }
    };
  }

  function translationRoutine() {
    try {
      if (piecesToTranslate && pageIsVisible) {
        (function () {
          if (piecesToTranslate.length < 1) return;
          const innerHeight = window.innerHeight;
          const isGoogle = currentPageTranslatorService === "google";
          function isInScreen(element) {
            if (!element) return false;
            const rect = element.getBoundingClientRect();
            return rect.bottom > 0 && rect.top < innerHeight;
          }
          function snapshotMatches(snapshot) {
            return snapshot && snapshot.every(({ node, text }) =>
              node.isConnected && node.textContent === text);
          }
          const currentFooCount = fooCount;
          const initial = [];
          const recoveries = [];
          piecesToTranslate.forEach((piece) => {
            if (piece.isTranslated || piece.pendingSource || piece.obsolete || piece.failed) return;
            if (piece.retrySource && !snapshotMatches(piece.retrySource)) {
              piece.obsolete = true;
              return;
            }
            if (piece.retryAt > Date.now()) return;
            if (!isInScreen(piece.topElement) && !isInScreen(piece.bottomElement)) return;
            const retrying = (piece.attempts || 0) > 0;
            const release = retrying && isGoogle ? acquireGoogleRecovery() : null;
            if (retrying && isGoogle && !release) return;
            piece.pendingSource = piece.nodes.map((node) => ({ node, text: node.textContent }));
            piece.attempts = (piece.attempts || 0) + 1;
            if (retrying) recoveries.push({ piece, release });
            else initial.push(piece);
          });

          async function requestPieces(pieces, retrying = false, release = null) {
            try {
              let results;
              try {
                results = await backgroundTranslateHTML(
                  currentPageTranslatorService, currentSourceLanguage, currentTargetLanguage,
                  pieces.map((piece) => {
                    // Keep dictionary markers/cache keys stable across retries
                    // of this exact source revision.
                    if (!piece.preparedSource) piece.preparedSource = piece.pendingSource.map(({ text }) =>
                      filterKeywordsInText(text, customDictionary, currentPageTranslatorService));
                    return piece.preparedSource;
                  }),
                  dontSortResults, retrying && isGoogle, isGoogle
                );
              } catch (_) {
                results = null;
              }
              if (pageLanguageState !== "translated" || currentFooCount !== fooCount) return;
              const validPieces = [];
              const validResults = [];
              pieces.forEach((piece, i) => {
                const snapshot = piece.pendingSource;
                piece.pendingSource = null;
                if (piece.obsolete || !snapshotMatches(snapshot)) {
                  piece.obsolete = true;
                  return;
                }
                const row = results && results[i];
                // With unsorted results the rows follow Google's output order and
                // are not tied to node positions (an empty first row or extra rows
                // are normal), so the position-by-position check does not apply.
                // The background has already checked completeness on the sorted
                // result and answers an empty list when it rejects a block.
                const nodeSkipped = ({ node, text }) => !text.trim() || isProtectedIdentityText(node);
                const hasText = (value) => typeof value === "string" && value.trim();
                const usable = Array.isArray(row) && (!isGoogle ||
                  (dontSortResults
                    ? snapshot.every(nodeSkipped) || row.some(hasText)
                    : snapshot.every((item, j) => nodeSkipped(item) || hasText(row[j]))));
                if (!usable && isGoogle) {
                  // 1.10 diagnostics only: record why this block is not usable.
                  try {
                    const why = !results ? "nessuna risposta dal background"
                      : !Array.isArray(row) ? "riga non valida" : "testo mancante";
                    let detail = {};
                    if (Array.isArray(row)) {
                      const miss = snapshot.findIndex(({ node, text }, j) => text.trim() &&
                        !isProtectedIdentityText(node) && !(typeof row[j] === "string" && row[j].trim()));
                      detail = { nodi: snapshot.length, righe: row.length, primoMancante: miss,
                        testoMancante: miss >= 0 ? snapshot[miss].text.trim().slice(0, 40) : null };
                    }
                    console.warn("[TWP-DIAG] scarto pagina:", why, JSON.stringify(detail),
                      (snapshot[0]?.text || "").trim().slice(0, 60));
                  } catch (_) {}
                }
                if (usable) {
                  piece.isTranslated = true;
                  piece.retrySource = null;
                  validPieces.push(piece);
                  validResults.push(row);
                } else if (isGoogle && piece.attempts < 3 &&
                    snapshot.some(({ node }) => !isProtectedIdentityText(node))) {
                  piece.retrySource = snapshot;
                  piece.retryAt = Date.now() + (piece.attempts === 1 ? 1500 : 4000);
                  try { console.warn("[TWP-DIAG] nuovo tentativo", piece.attempts, (snapshot[0]?.text || "").trim().slice(0, 60)); } catch (_) {}
                } else {
                  // Keep exhausted work known to tab-return reconciliation so
                  // switching tabs cannot reset the per-revision retry budget.
                  piece.failed = true;
                  piece.retrySource = snapshot;
                  try { console.warn("[TWP-DIAG] blocco lasciato in originale dopo", piece.attempts, "tentativi", (snapshot[0]?.text || "").trim().slice(0, 60)); } catch (_) {}
                }
              });
              translateResults(validPieces, validResults);
            } finally {
              if (release) release();
            }
          }
          if (initial.length) requestPieces(initial).catch(console.error);
          recoveries.forEach(({ piece, release }) =>
            requestPieces([piece], true, release).catch(console.error));

          const attributesToTranslateNow = [];
          attributesToTranslate.forEach((ati) => {
            if (!ati.isTranslated && isInScreen(ati.node)) {
              ati.isTranslated = true;
              attributesToTranslateNow.push(ati);
            }
          });
          if (attributesToTranslateNow.length > 0) {
            backgroundTranslateText(
              currentPageTranslatorService, currentSourceLanguage, currentTargetLanguage,
              attributesToTranslateNow.map((ati) => ati.original)
            ).then((results) => {
              if (pageLanguageState === "translated" && currentFooCount === fooCount) {
                translateAttributes(attributesToTranslateNow, results);
              }
            });
          }
        })();
      }
    } catch (e) {
      console.error(e);
    }
    clearTimeout(translationRoutine_handler);
    translationRoutine_handler = setTimeout(translationRoutine, 300);
  }

  translationRoutine();

  function translatePageTitle() {
    const title = document.querySelector("title");
    if (
      title &&
      (title.classList.contains("notranslate") ||
        title.getAttribute("translate") === "no")
    ) {
      return;
    }
    if (document.title.trim().length < 1) return;
    originalPageTitle = document.title;

    backgroundTranslateSingleText(
      currentPageTranslatorService,
      currentSourceLanguage,
      currentTargetLanguage,
      originalPageTitle
    ).then((result) => {
      if (result) {
        document.title = result;
      }
    });
  }

  const pageLanguageStateObservers = [];

  pageTranslator.onPageLanguageStateChange = function (callback) {
    pageLanguageStateObservers.push(callback);
  };

  var translationRoutine_handler = null;

  pageTranslator.translatePage = function (targetLanguage) {
    manuallyRestored = false;
    fooCount++;
    pageTranslator.restorePage(true);
    showOriginal.enable();
    chrome.runtime.sendMessage(
      { action: "removeTranslationsWithError" },
      checkedLastError
    );

    if (targetLanguage) {
      currentTargetLanguage = targetLanguage;
    }

    customDictionary = sortDictionary(twpConfig.get("customDictionary"));

    // https://github.com/FilipePS/Traduzir-paginas-web/issues/619
    if (
      location.hostname === "sberbank.com" ||
      location.hostname === "www.sberbank.com"
    ) {
      document.body.classList.remove("notranslate");
    }

    if (location.hostname === "pdf.translatewebpages.org") {
      document.getElementById("scaleSelect").value = "1.5";
      document.getElementById("scaleSelect").dispatchEvent(new Event("change"));
    }

    piecesToTranslate = getPiecesToTranslate();
    attributesToTranslate = getAttributesToTranslate();

    pageLanguageState = "translated";
    chrome.runtime.sendMessage(
      {
        action: "setPageLanguageState",
        pageLanguageState,
      },
      checkedLastError
    );
    pageLanguageStateObservers.forEach((callback) =>
      callback(pageLanguageState)
    );
    currentPageLanguage = currentTargetLanguage;

    translatePageTitle();

    enableMutatinObserver();

    const translationGeneration = fooCount;
    twitterTranslator.start({
      isProtected: isProtectedIdentityText,
      retryFailed: currentPageTranslatorService === "google",
      acquireRecovery: acquireGoogleRecovery,
      dynamic: twpConfig.get("translateDynamicallyCreatedContent") === "yes",
      getPieces(post) {
        if (post.closest('.notranslate, [translate="no"], [contenteditable="true"]')) return [];
        return getPiecesToTranslate(post, true);
      },
      async translate(sources, retryFailedTranslation = false) {
        const service = currentPageTranslatorService;
        const sourceLanguage = currentSourceLanguage;
        const targetLanguage = currentTargetLanguage;
        const dictionary = customDictionary;
        const unsorted = dontSortResults;
        const results = await backgroundTranslateHTML(
          service, sourceLanguage, targetLanguage,
          sources.map((piece) => piece.map((text) =>
            filterKeywordsInText(text, dictionary, service)
          )), unsorted, retryFailedTranslation, service === "google"
        );
        if (translationGeneration !== fooCount || !Array.isArray(results)) return [];
        return Promise.all(sources.map((piece, i) => Promise.all(piece.map((text, j) => {
          let translated = results[i] && results[i][j];
          if (typeof translated !== "string") return null;
          if (unsorted && j === piece.length - 1 && results[i].length > piece.length) {
            translated += " " + results[i].slice(j + 1).join(" ");
          }
          return handleCustomWords(translated, text, dictionary, service, sourceLanguage, targetLanguage);
        }))));
      },
    });

    translationRoutine();
  };

  pageTranslator.restorePage = function (internal = false) {
    if (!internal) manuallyRestored = true;
    fooCount++;
    twitterTranslator.restore();
    piecesToTranslate = [];

    showOriginal.disable();
    disableMutatinObserver();

    pageLanguageState = "original";
    chrome.runtime.sendMessage(
      {
        action: "setPageLanguageState",
        pageLanguageState,
      },
      checkedLastError
    );
    pageLanguageStateObservers.forEach((callback) =>
      callback(pageLanguageState)
    );
    currentPageLanguage = originalTabLanguage;

    if (originalPageTitle) {
      document.title = originalPageTitle;
    }
    originalPageTitle = null;

    for (const ntr of nodesToRestore) {
      if (ntr.node === ntr.original) {
        if (ntr.node.textContent === ntr.translatedText) {
          ntr.node.textContent = ntr.originalText;
        }
      } else {
        ntr.node.replaceWith(ntr.original);
      }
      if (ntr.originalScale) {
        ntr.parentNode.style.transform = `scaleX(${ntr.originalScale}`;
      }
    }
    nodesToRestore = [];

    //TODO não restaurar atributos que foram modificados
    for (const ati of attributesToTranslate) {
      if (ati.isTranslated) {
        ati.node.setAttribute(ati.attrName, ati.original);
      }
    }
    attributesToTranslate = [];
  };

  pageTranslator.swapTranslationService = function (newServiceName) {
    currentPageTranslatorService = newServiceName;
    if (pageLanguageState === "translated") {
      pageTranslator.translatePage();
    }
  };

  pageTranslator.improveTranslation = function (info) {
    currentPageTranslatorService = info.pageTranslatorService;
    dontSortResults = info.dontSortResults === "yes" ? true : false;
    currentSourceLanguage = info.sourceLanguage;
    if (pageLanguageState === "translated") {
      pageTranslator.translatePage(info.targetLanguage);
    }
  };

  let alreadyGotTheLanguage = false;
  const observers = [];

  pageTranslator.onGetOriginalTabLanguage = function (callback) {
    if (alreadyGotTheLanguage) {
      callback(originalTabLanguage);
    } else {
      observers.push(callback);
    }
  };

  let textContentLanguageDetectionPromise = null;

  chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
    if (request.action === "translatePage") {
      if (request.targetLanguage === "original") {
        pageTranslator.restorePage();
      } else {
        pageTranslator.translatePage(request.targetLanguage);
      }
    } else if (request.action === "restorePage") {
      pageTranslator.restorePage();
    } else if (request.action === "getOriginalTabLanguage") {
      pageTranslator.onGetOriginalTabLanguage(function () {
        sendResponse(originalTabLanguage);
      });
      return true;
    } else if (request.action === "getCurrentPageLanguage") {
      sendResponse(currentPageLanguage);
    } else if (request.action === "getCurrentPageLanguageState") {
      sendResponse(pageLanguageState);
    } else if (request.action === "getCurrentPageTranslatorService") {
      sendResponse(currentPageTranslatorService);
    } else if (request.action === "swapTranslationService") {
      pageTranslator.swapTranslationService(request.newServiceName);
    } else if (request.action === "toggle-translation") {
      if (pageLanguageState === "translated") {
        pageTranslator.restorePage();
      } else {
        pageTranslator.translatePage();
      }
    } else if (request.action === "autoTranslateBecauseClickedALink") {
      if (twpConfig.get("autoTranslateWhenClickingALink") === "yes") {
        pageTranslator.onGetOriginalTabLanguage(function () {
          if (
            pageLanguageState === "original" &&
            originalTabLanguage !== currentTargetLanguage &&
            twpConfig
              .get("neverTranslateLangs")
              .indexOf(originalTabLanguage) === -1 &&
            twpConfig.get("neverTranslateSites").indexOf(tabHostName) === -1
          ) {
            pageTranslator.translatePage();
          }
        });
      }
    } else if (request.action === "restorePagesWithServiceNames") {
      if (request.serviceNames.includes(currentPageTranslatorService)) {
        pageTranslator.restorePage();
        currentPageTranslatorService = request.newServiceName;
      }
    } else if (request.action === "improveTranslation") {
      pageTranslator.improveTranslation(request);
    } else if (request.action === "getCurrentSourceLanguage") {
      sendResponse(currentSourceLanguage);
    } else if (request.action === "getDontSortResults") {
      sendResponse(dontSortResults);
    } else if (request.action === "cleanUp") {
      pageTranslator.restorePage();
    } else if (request.action === "currentTargetLanguage") {
      sendResponse(currentTargetLanguage);
    } else if (request.action === "detectLanguageUsingTextContent") {
      if (textContentLanguageDetectionPromise) {
        textContentLanguageDetectionPromise.then((result) =>
          sendResponse(result)
        );
      } else {
        textContentLanguageDetectionPromise = new Promise((resolve) => {
          chrome.i18n.detectLanguage(
            document.body.innerText.trim().slice(0, 1000),
            (result) => {
              // checkedLastError();
              if (
                result &&
                result.languages &&
                result.languages.length > 0
              ) {
                resolve(result.languages[0].language);
                sendResponse(result.languages[0].language);
              } else {
                sendResponse("und");
              }
            }
          );
        });
      }
      return true;
    }
  });

  // Requests the detection of the tab language in the background
  if (window.self === window.top) {
    // is main frame
    let detectionInProgress = false;
    let detectionAttempts = 0;
    const onTabVisible = function () {
      if (detectionInProgress || detectionAttempts >= 3 || manuallyRestored ||
          (alreadyGotTheLanguage && originalTabLanguage !== "und")) return;
      detectionInProgress = true;
      detectionAttempts++;
      chrome.runtime.sendMessage(
        {
          action: "detectTabLanguage",
        },
        (result) => {
          detectionInProgress = false;
          checkedLastError();

          result = result || "und";
          if (manuallyRestored) {
            originalTabLanguage = twpLang.fixTLanguageCode(result) || "und";
            observers.forEach((callback) => callback(originalTabLanguage));
            alreadyGotTheLanguage = true;
            return;
          }
          if (result === "und") {
            originalTabLanguage = result;
            if (
              (twpConfig.get("alwaysTranslateSites").indexOf(tabHostName) !==
                -1 ||
                (location.hostname === "pdf.translatewebpages.org" &&
                  twpConfig.get("neverTranslateSites").indexOf(tabHostName) ===
                    -1)) &&
              !platformInfo.isMobile.any
            ) {
              pageTranslator.translatePage();
            }
          } else {
            const langCode = twpLang.fixTLanguageCode(result);
            if (langCode) {
              originalTabLanguage = langCode;
            }
            if (
              (location.hostname === "pdftohtml.translatewebpages.org" &&
                location.href.indexOf("?autotranslate") !== -1 &&
                twpConfig.get("neverTranslateSites").indexOf(tabHostName) ===
                  -1) ||
              (location.hostname === "pdf.translatewebpages.org" &&
                twpConfig.get("neverTranslateSites").indexOf(tabHostName) ===
                  -1)
            ) {
              pageTranslator.translatePage();
            } else {
              if (
                location.hostname !== "translate.googleusercontent.com" &&
                location.hostname !== "translate.google.com" &&
                location.hostname !== "translate.yandex.com" &&
                location.hostname !== "www.deepl.com" &&
                location.hostname !== "translated.turbopages.org" &&
                !location.hostname.endsWith("translate.goog") &&
                location.hostname !== "sberbank.com" &&
                location.hostname !== "www.sberbank.com" // https://github.com/FilipePS/Traduzir-paginas-web/issues/619
              ) {
                if (
                  pageLanguageState === "original" &&
                  // !platformInfo.isMobile.any &&
                  !chrome.extension.inIncognitoContext
                ) {
                  if (
                    twpConfig
                      .get("neverTranslateSites")
                      .indexOf(tabHostName) === -1
                  ) {
                    if (
                      langCode &&
                      langCode !== currentTargetLanguage &&
                      twpConfig
                        .get("alwaysTranslateLangs")
                        .indexOf(langCode) !== -1
                    ) {
                      pageTranslator.translatePage();
                    } else if (
                      twpConfig
                        .get("alwaysTranslateSites")
                        .indexOf(tabHostName) !== -1 &&
                      !platformInfo.isMobile.any
                    ) {
                      pageTranslator.translatePage();
                    }
                  }
                }
              }
            }
          }

          observers.forEach((callback) => callback(originalTabLanguage));
          alreadyGotTheLanguage = true;
        }
      );
    };
    retryInitialLanguageDetection = onTabVisible;
    setTimeout(function () {
      if (document.visibilityState == "visible") {
        onTabVisible();
      } else {
        const handleVisibilityChange = function () {
          if (document.visibilityState == "visible") {
            document.removeEventListener(
              "visibilitychange",
              handleVisibilityChange
            );
            onTabVisible();
          }
        };
        document.addEventListener(
          "visibilitychange",
          handleVisibilityChange,
          false
        );
      }
    }, 150);
  } else {
    // is subframe (iframe)
    chrome.runtime.sendMessage(
      {
        action: "getMainFrameTabLanguage",
      },
      (result) => {
        checkedLastError();

        originalTabLanguage = result || "und";
        observers.forEach((callback) => callback(originalTabLanguage));
        alreadyGotTheLanguage = true;
      }
    );

    chrome.runtime.sendMessage(
      {
        action: "getMainFramePageLanguageState",
      },
      (result) => {
        checkedLastError();

        if (
          result === "translated" &&
          pageLanguageState === "original" &&
          twpConfig.get("enableIframePageTranslation") === "yes"
        ) {
          pageTranslator.translatePage();
        }
      }
    );
  }

  showOriginal.enabledObserverSubscribe(function () {
    if (pageLanguageState !== "original") {
      pageTranslator.translatePage();
    }
  });
});
