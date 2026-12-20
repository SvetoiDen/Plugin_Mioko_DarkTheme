(() => {
  'use strict';

  const CUSTOM_STYLE_ID = 'mioko-theme-fix-custom';
  const MARK_ATTR = 'data-mioko-xpath-rule';
  const RULE_PREFIX = 'mioko-xpath-';
  let observer = null;
  let scheduled = false;
  let xpathRules = [];
  let active = false;
  let lastCustomCss = '';

  function parseCustomCss(source) {
    const rules = [];
    // Поддерживаются оба варианта:
    // 1) @xpath: /html/body/... { ... }
    // 2) /* @xpath: /html/body/... */ { ... }
    // Выражение для обычного декоратора занимает одну строку;
    // в комментарий-декоратор можно записывать XPath в несколько строк.
    const xpathBlock =
      /\/\*\s*@xpath\s*:\s*([\s\S]*?)\*\/\s*\{([\s\S]*?)\}|^[ \t]*@xpath[ \t]*:[ \t]*([^\r\n]+)\s*\{([\s\S]*?)\}/gm;

    let normalCss = source;
    const matches = [...source.matchAll(xpathBlock)];

    for (let index = 0; index < matches.length; index++) {
      const match = matches[index];
      const expression = (match[1] ?? match[3] ?? '').trim();
      const declarations = (match[2] ?? match[4] ?? '').trim();

      if (!expression) {
        throw new Error(`XPath-правило №${index + 1}: пустое выражение.`);
      }
      if (!declarations) {
        throw new Error(`XPath-правило №${index + 1}: пустой блок CSS.`);
      }

      try {
        // Проверяем выражение. Абсолютные пути /html/body/... поддерживаются.
        document.evaluate(
          expression,
          document,
          null,
          XPathResult.ORDERED_NODE_SNAPSHOT_TYPE,
          null
        );
      } catch (error) {
        throw new Error(`XPath-правило №${index + 1} некорректно: ${error.message}`);
      }

      rules.push({
        id: `${RULE_PREFIX}${index}`,
        expression,
        declarations
      });

      normalCss = normalCss.replace(match[0], '');
    }

    // Если после разбора остался @xpath-декоратор, значит формат блока повреждён.
    if (/(?:\/\*\s*@xpath\s*:|^[ \t]*@xpath[ \t]*:)/m.test(normalCss)) {
      throw new Error(
        'Не удалось разобрать @xpath. Ожидается @xpath: XPath { CSS } или /* @xpath: XPath */ { CSS }.'
      );
    }

    return { normalCss, rules };
  }

  function validateDeclarations(declarations) {
    const probe = document.createElement('div').style;
    probe.cssText = declarations;
    if (!probe.length) throw new Error('В XPath-блоке не найдено корректных CSS-свойств.');
    return probe.cssText;
  }

  function clearXPathMarks() {
    document.querySelectorAll(`[${MARK_ATTR}]`).forEach(element => {
      const value = element.getAttribute(MARK_ATTR) || '';
      if (value.startsWith(RULE_PREFIX)) element.removeAttribute(MARK_ATTR);
    });
  }

  function ensureStyle(id, cssText) {
    let style = document.getElementById(id);
    if (!style) {
      style = document.createElement('style');
      style.id = id;
      (document.head || document.documentElement).appendChild(style);
    }
    style.textContent = cssText;
  }

  function applyXPathRules() {
    if (!active || !xpathRules.length) return;
    for (const rule of xpathRules) {
      try {
        const result = document.evaluate(
          rule.expression,
          document,
          null,
          XPathResult.ORDERED_NODE_SNAPSHOT_TYPE,
          null
        );
        for (let i = 0; i < result.snapshotLength; i++) {
          const node = result.snapshotItem(i);
          if (node?.nodeType === Node.ELEMENT_NODE) node.setAttribute(MARK_ATTR, rule.id);
        }
      } catch (error) {
        console.warn(`[Mioko Theme Fix] Ошибка XPath (${rule.expression}):`, error);
      }
    }
  }

  function buildXPathCss(rules) {
    return rules.map(rule => {
      const selector = `[${MARK_ATTR}="${rule.id}"]`;
      return `${selector} { ${validateDeclarations(rule.declarations)} }`;
    }).join('\n');
  }

  function scheduleXPathPass() {
    if (!active || scheduled) return;
    scheduled = true;
    queueMicrotask(() => {
      scheduled = false;
      applyXPathRules();
    });
  }

  function startObserver() {
    if (observer || !document.documentElement) return;
    observer = new MutationObserver(() => scheduleXPathPass());
    observer.observe(document.documentElement, { childList: true, subtree: true });
  }

  function stopObserver() {
    observer?.disconnect();
    observer = null;
  }

  async function enable(customCss = '') {
    active = true;

    // Пока пользователь не загрузил CSS-файл, расширение ничего не оформляет.
    if (!customCss || !customCss.trim()) {
      stopObserver();
      document.getElementById(CUSTOM_STYLE_ID)?.remove();
      clearXPathMarks();
      xpathRules = [];
      lastCustomCss = '';
      return;
    }

    if (customCss !== lastCustomCss) {
      clearXPathMarks();
      const parsed = parseCustomCss(customCss);
      xpathRules = parsed.rules;
      lastCustomCss = customCss;
      ensureStyle(CUSTOM_STYLE_ID, `${parsed.normalCss}\n${buildXPathCss(xpathRules)}`);
    } else if (!document.getElementById(CUSTOM_STYLE_ID)) {
      const parsed = parseCustomCss(customCss);
      xpathRules = parsed.rules;
      ensureStyle(CUSTOM_STYLE_ID, `${parsed.normalCss}\n${buildXPathCss(xpathRules)}`);
    }
    applyXPathRules();
    console.info(`[Mioko Theme Fix] Найдено и подключено XPath-правил: ${xpathRules.length}`);
    startObserver();
  }

  function disable() {
    active = false;
    stopObserver();
    document.getElementById(CUSTOM_STYLE_ID)?.remove();
    clearXPathMarks();
    xpathRules = [];
    lastCustomCss = '';
  }

  async function syncSettings() {
    try {
      const settings = await chrome.storage.local.get(['enabled', 'customCss']);
      if (settings.enabled === false) disable();
      else await enable(settings.customCss || '');
    } catch (error) {
      console.error('[Mioko Theme Fix] Не удалось прочитать настройки:', error);
    }
  }

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && (changes.enabled || changes.customCss)) syncSettings();
  });

  // Небольшой публичный интерфейс для отладки из DevTools.
  window.MiokoThemeFix = Object.freeze({
    enable: () => enable(lastCustomCss),
    disable,
    reload: syncSettings,
    parseCustomCss
  });

  syncSettings();
})();
