const enabledInput = document.getElementById('enabled');
const fileInput = document.getElementById('cssFile');
const fileName = document.getElementById('fileName');
const loadButton = document.getElementById('loadCss');
const clearButton = document.getElementById('clearCss');
const status = document.getElementById('status');
let selectedText = null;

function showStatus(message, type = '') {
  status.textContent = message;
  status.className = `status ${type}`.trim();
}

async function refresh() {
  const data = await chrome.storage.local.get(['enabled', 'customCss', 'customCssName']);
  enabledInput.checked = Boolean(data.customCss) && data.enabled !== false;
  if (data.customCss) {
    fileName.textContent = data.customCssName || 'Пользовательский CSS загружен';
    showStatus('Файл сохранён и будет применяться при включённых стилях.', 'success');
  } else {
    fileName.textContent = 'Выбрать CSS-файл';
    showStatus('Файл не загружен — стили не применяются.');
  }
}

enabledInput.addEventListener('change', async () => {
  await chrome.storage.local.set({ enabled: enabledInput.checked });
  showStatus(enabledInput.checked ? 'Стили включены.' : 'Стили отключены.');
});

fileInput.addEventListener('change', async () => {
  const file = fileInput.files?.[0];
  selectedText = null;
  loadButton.disabled = true;
  if (!file) {
    fileName.textContent = 'Выбрать CSS-файл';
    return;
  }
  if (!file.name.toLowerCase().endsWith('.css')) {
    showStatus('Выберите файл с расширением .css.', 'error');
    fileInput.value = '';
    return;
  }
  try {
    selectedText = await file.text();
    if (!selectedText.trim()) throw new Error('Файл пустой.');
    fileName.textContent = file.name;
    loadButton.disabled = false;
    showStatus(`Файл выбран (${file.size.toLocaleString('ru-RU')} байт).`);
  } catch (error) {
    showStatus(error.message || 'Не удалось прочитать файл.', 'error');
  }
});

loadButton.addEventListener('click', async () => {
  if (selectedText === null) return;
  try {
    await chrome.storage.local.set({
      customCss: selectedText,
      customCssName: fileInput.files?.[0]?.name || 'custom.css',
      enabled: true
    });
    enabledInput.checked = true;
    showStatus('CSS сохранён. Правила загружены и включены.', 'success');
  } catch (error) {
    showStatus(`Ошибка сохранения: ${error.message}`, 'error');
  }
});

clearButton.addEventListener('click', async () => {
  await chrome.storage.local.remove(['customCss', 'customCssName']);
  await chrome.storage.local.set({ enabled: false });
  enabledInput.checked = false;
  selectedText = null;
  fileInput.value = '';
  loadButton.disabled = true;
  fileName.textContent = 'Выбрать CSS-файл';
  showStatus('Пользовательский CSS удалён.', 'success');
});

refresh().catch(error => showStatus(`Ошибка настроек: ${error.message}`, 'error'));
