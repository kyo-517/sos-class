chrome.action.onClicked.addListener(async (tab) => {
  if (
    new URL(tab.url).origin !== "https://look.tongji.edu.cn" &&
    !tab.title?.includes("同济大学操作系统课程")
  ) {
    await chrome.action.setBadgeText({ tabId: tab.id, text: "课程页" });
    return;
  }
  try {
    await chrome.scripting.executeScript({
      target: { tabId: tab.id, allFrames: true },
      files: ["extract.js"],
    });
  } catch {
    await chrome.action.setBadgeText({ tabId: tab.id, text: "重试" });
  }
});
