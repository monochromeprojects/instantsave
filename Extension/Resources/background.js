// Toolbar button: save whatever is on screen in the current Instagram tab.
browser.action.onClicked.addListener((tab) => {
  browser.tabs.sendMessage(tab.id, { type: "save-visible" }).catch(() => {});
});
