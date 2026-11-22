document.getElementById('btnOpenClearRemarkModal').addEventListener('click', async () => {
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
      files: ['sgs_clear_remark.js']
    });
    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      world: 'MAIN',
      func: () => {
        if (typeof window.openNextSgsClearRemarkModal === 'function') {
          window.openNextSgsClearRemarkModal();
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
