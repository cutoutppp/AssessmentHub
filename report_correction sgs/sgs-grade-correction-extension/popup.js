document.getElementById('btnOpenSyncModal').addEventListener('click', async () => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab || !tab.url || !tab.url.includes('bopp-obec.info')) {
    chrome.tabs.create({ url: 'https://sgs.bopp-obec.info/sgs/TblTranscripts/Edit-TblTranscripts-TableAll.aspx' });
    window.close();
    return;
  }

  try {
    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      world: 'MAIN',
      files: ['sgs_grade_sync.js']
    });
    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      world: 'MAIN',
      func: () => {
        if (typeof window.openNextSgsGradeSyncModal === 'function') {
          window.openNextSgsGradeSyncModal();
        }
      }
    });
  } catch (e) {}
  window.close();
});

document.getElementById('btnGoToSgsPage').addEventListener('click', () => {
  chrome.tabs.create({ url: 'https://sgs.bopp-obec.info/sgs/TblTranscripts/Edit-TblTranscripts-TableAll.aspx' });
  window.close();
});
