(function (root) {
	"use strict";

	var activeLink = null;

	function element(id) {
		return root.document.getElementById(id);
	}

	function update(message, link) {
		var status = element("local-link-status");
		var connect = element("connect-local-link");
		var disconnect = element("disconnect-local-link");
		var room = element("local-link-room");
		var player = element("local-link-player");
		if (status) {
			status.textContent = message;
		}
		var connecting = !!(link && !link.disconnected);
		var connected = !!(link && link.connected && !link.disconnected);
		if (connect) {
			connect.disabled = connecting;
		}
		if (disconnect) {
			disconnect.disabled = !connected;
		}
		if (room) {
			room.disabled = connecting;
		}
		if (player) {
			player.disabled = connecting;
		}
	}

	function generateRoom() {
		var room = element("local-link-room");
		if (!room) {
			return;
		}
		var random = new Uint32Array(2);
		if (root.crypto && typeof root.crypto.getRandomValues == "function") {
			root.crypto.getRandomValues(random);
		} else {
			random[0] = Math.floor(Math.random() * 0xffffffff);
			random[1] = Math.floor(Math.random() * 0xffffffff);
		}
		room.value = "gba-" + random[0].toString(36) + random[1].toString(36);
		room.focus();
		room.select();
		update("房间号已生成；在其他标签页使用相同编号。", activeLink);
	}

	function connect() {
		if (root.gbajs2StateRestoreInProgress) {
			update("状态恢复完成后再连接本机多人。", activeLink);
			return Promise.resolve(null);
		}
		if (activeLink && activeLink.connected && !activeLink.disconnected) {
			return Promise.resolve(activeLink);
		}
		if (!root.gba || !root.gba.hasRom || !root.gba.hasRom()) {
			update("请先载入同一款游戏，再连接本机多人。", null);
			return Promise.resolve(null);
		}
		var room = element("local-link-room");
		var player = element("local-link-player");
		if (!room || !player || typeof root.GameBoyAdvanceLocalLink != "function") {
			update("本机多人连接组件不可用，请重新载入页面。", null);
			return Promise.resolve(null);
		}
		try {
			var link = new root.GameBoyAdvanceLocalLink(root.gba, {
				room: room.value.trim(),
				playerId: Number(player.value)
			});
			activeLink = link;
			link.onStatus = function (message, currentLink) {
				update(message, currentLink);
			};
			update("正在检查游戏版本并连接……", link);
			return link.connect().then(
				function () {
					update(link.status, link);
					return link;
				},
				function (error) {
					if (activeLink === link) {
						activeLink = null;
					}
					link.disconnect("连接失败：" + (error.message || error));
					update("连接失败：" + (error.message || error), null);
					return null;
				}
			);
		} catch (error) {
			update("无法连接：" + (error.message || error), null);
			return Promise.resolve(null);
		}
	}

	function disconnect() {
		if (activeLink) {
			activeLink.disconnect();
			activeLink = null;
		}
		update("已断开本机联机。", null);
	}

	root.generateLocalLinkRoom = generateRoom;
	root.connectLocalLink = connect;
	root.disconnectLocalLink = disconnect;
	root.addEventListener("pagehide", function () {
		if (activeLink) {
			activeLink.disconnect("页面已关闭");
			activeLink = null;
		}
	});
})(window);
