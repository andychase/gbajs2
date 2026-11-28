var stateSlotStatusRequest = 0;

function stateSlotNumber() {
	var select = document.getElementById("state-slot-number");
	return select ? parseInt(select.value, 10) || 1 : 1;
}

function stateSlotMessage(message, requestId) {
	if (requestId === undefined) {
		requestId = ++stateSlotStatusRequest;
	}
	if (requestId !== stateSlotStatusRequest) {
		return false;
	}
	var status = document.getElementById("state-slot-status");
	if (status) {
		status.textContent = message;
	}
	return true;
}

function stateSlotErrorMessage(error) {
	var message = error && error.message ? error.message : String(error || "");
	if (message.indexOf("empty") >= 0) {
		return "这个槽位还没有状态存档。";
	}
	if (message.indexOf("different game") >= 0) {
		return "状态文件与当前游戏不匹配，未载入。";
	}
	if (
		message.indexOf("unavailable") >= 0 ||
		message.indexOf("QuotaExceeded") >= 0
	) {
		return "浏览器本地存储不可用或空间不足；可导出状态文件备份。";
	}
	if (message.indexOf("No GBA game") >= 0) {
		return "请先载入一个游戏。";
	}
	return "操作失败：" + message;
}

function setStateSlotBusy(busy, operation) {
	stateSlotBusy = busy;
	stateSlotOperation = busy ? operation : "";
	[
		"state-slot-number",
		"save-state-slot",
		"load-state-slot",
		"delete-state-slot",
		"export-state-slot",
		"import-state-slot",
		"import-state-file",
		"reset-game",
		"import-current-savedata-button",
		"saveloader-ingame"
	].forEach(function (id) {
		var control = document.getElementById(id);
		if (control) {
			control.disabled = busy;
		}
	});
	var pause = document.getElementById("pause");
	if (pause) {
		pause.disabled = busy && operation === "load";
	}
}

function refreshStateSlotStatus() {
	var requestId = ++stateSlotStatusRequest;
	if (!stateSlots || !gba || !gba.hasRom()) {
		stateSlotMessage("载入游戏后，可在这里保存和载入 9 个状态槽位。", requestId);
		return Promise.resolve(null);
	}
	var slot = stateSlotNumber();
	stateSlotMessage("正在读取槽位 " + slot + "…", requestId);
	return stateSlots
		.get(slot)
		.then(function (record) {
			if (requestId !== stateSlotStatusRequest || slot !== stateSlotNumber()) {
				return null;
			}
			if (!record) {
				stateSlotMessage("槽位 " + slot + " 为空。", requestId);
				return null;
			}
			stateSlotMessage(
				"槽位 " + slot + " · " + new Date(record.savedAt).toLocaleString(),
				requestId
			);
			return record;
		})
		.catch(function (error) {
			if (requestId === stateSlotStatusRequest && slot === stateSlotNumber()) {
				stateSlotMessage(stateSlotErrorMessage(error), requestId);
			}
			return null;
		});
}

function saveStateSlot() {
	if (!stateSlots || stateSlotBusy) {
		return;
	}
	var slot = stateSlotNumber();
	setStateSlotBusy(true, "save");
	stateSlotMessage("正在保存到槽位 " + slot + "…");
	return Promise.resolve()
		.then(function () {
			return stateSlots.save(slot);
		})
		.then(function () {
			return refreshStateSlotStatus();
		})
		.catch(function (error) {
			stateSlotMessage(stateSlotErrorMessage(error));
		})
		.then(function () {
			setStateSlotBusy(false);
		});
}

function loadStateSlot() {
	if (!stateSlots || stateSlotBusy) {
		return;
	}
	var slot = stateSlotNumber();
	setStateSlotBusy(true, "load");
	stateSlotMessage("正在载入槽位 " + slot + "…");
	return Promise.resolve()
		.then(function () {
			return stateSlots.load(slot);
		})
		.then(function () {
			var pause = document.getElementById("pause");
			pause.textContent = gba.paused ? "继续" : "暂停";
			stateSlotMessage("槽位 " + slot + " 已载入。");
		})
		.catch(function (error) {
			stateSlotMessage(stateSlotErrorMessage(error));
		})
		.then(function () {
			setStateSlotBusy(false);
		});
}

function deleteStateSlot() {
	if (!stateSlots || stateSlotBusy) {
		return;
	}
	var slot = stateSlotNumber();
	if (!window.confirm("删除槽位 " + slot + " 的状态存档？")) {
		return;
	}
	setStateSlotBusy(true, "delete");
	return stateSlots
		.remove(slot)
		.then(function () {
			stateSlotMessage("槽位 " + slot + " 已清空。");
		})
		.catch(function (error) {
			stateSlotMessage(stateSlotErrorMessage(error));
		})
		.then(function () {
			setStateSlotBusy(false);
		});
}

function setStateDownload(blob, filename) {
	var link = document.getElementById("state-slot-download-link");
	var urlAPI = window.URL || window.webkitURL;
	if (!link) {
		return Promise.reject(new Error("状态下载链接不可用"));
	}
	if (link.dataset.objectUrl && urlAPI && urlAPI.revokeObjectURL) {
		urlAPI.revokeObjectURL(link.dataset.objectUrl);
		delete link.dataset.objectUrl;
	}
	if (urlAPI && typeof urlAPI.createObjectURL === "function") {
		try {
			var objectURL = urlAPI.createObjectURL(blob);
			link.href = objectURL;
			link.dataset.objectUrl = objectURL;
			link.download = filename;
			link.hidden = false;
			return Promise.resolve(true);
		} catch (error) {
			// Continue with a data URL for browsers that disable object URLs.
		}
	}
	return new Promise(function (resolve, reject) {
		try {
			var reader = new FileReader();
			reader.onload = function (event) {
				link.href = event.target.result;
				link.download = filename;
				link.hidden = false;
				resolve(true);
			};
			reader.onerror = function () {
				reject(reader.error || new Error("无法读取状态文件"));
			};
			reader.readAsDataURL(blob);
		} catch (error) {
			reject(error);
		}
	});
}

function exportStateSlot() {
	if (!stateSlots || stateSlotBusy) {
		return;
	}
	var slot = stateSlotNumber();
	setStateSlotBusy(true, "export");
	stateSlotMessage("正在生成状态文件…");
	return stateSlots
		.exportCurrent(slot)
		.then(function (blob) {
			var code = gba.rom && gba.rom.code ? gba.rom.code : "game";
			return setStateDownload(blob, code + "-slot-" + slot + ".gbsstate");
		})
		.then(function () {
			stateSlotMessage("状态文件已准备好，点击下方链接下载。");
		})
		.catch(function (error) {
			stateSlotMessage(stateSlotErrorMessage(error));
		})
		.then(function () {
			setStateSlotBusy(false);
		});
}

function importStateSlot(file) {
	if (!file || !stateSlots || stateSlotBusy) {
		return;
	}
	var slot = stateSlotNumber();
	setStateSlotBusy(true, "load");
	stateSlotMessage("正在校验并载入状态文件…");
	return stateSlots
		.import(file, slot)
		.then(function (record) {
			var pause = document.getElementById("pause");
			pause.textContent = gba.paused ? "继续" : "暂停";
			stateSlotMessage(
				record.persisted
					? "状态文件已载入并保存到槽位 " + slot + "。"
					: "状态文件已载入；浏览器无法保存槽位，请保留原文件备份。"
			);
		})
		.catch(function (error) {
			stateSlotMessage(stateSlotErrorMessage(error));
		})
		.then(function () {
			setStateSlotBusy(false);
		});
}

window.addEventListener("pagehide", function () {
	var link = document.getElementById("state-slot-download-link");
	var urlAPI = window.URL || window.webkitURL;
	if (link && link.dataset.objectUrl && urlAPI && urlAPI.revokeObjectURL) {
		urlAPI.revokeObjectURL(link.dataset.objectUrl);
		delete link.dataset.objectUrl;
	}
});
