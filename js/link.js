(function (root) {
	"use strict";

	var PROTOCOL_VERSION = 1;
	var PEER_TIMEOUT_MS = 5000;
	var HEARTBEAT_MS = 1000;
	var TRANSFER_TIMEOUT_MS = 1000;
	var MAX_ROOM_LENGTH = 32;

	function randomId() {
		var crypto = root.crypto;
		if (crypto && typeof crypto.getRandomValues == "function") {
			var bytes = new Uint8Array(16);
			crypto.getRandomValues(bytes);
			return Array.from(bytes, function (value) {
				return value.toString(16).padStart(2, "0");
			}).join("");
		}
		return (
			Date.now().toString(36) +
			Math.random().toString(36).slice(2) +
			Math.random().toString(36).slice(2)
		);
	}

	function validRoom(room) {
		return (
			typeof room == "string" &&
			room.length >= 1 &&
			room.length <= MAX_ROOM_LENGTH &&
			/^[a-zA-Z0-9_-]+$/.test(room)
		);
	}

	function LocalLink(core, options) {
		options = options || {};
		if (!core || !core.sio || !core.mmu || !core.mmu.cart) {
			throw new Error("Load a GBA game before joining local link play");
		}
		if (!validRoom(options.room)) {
			throw new Error("Room code must use 1–32 letters, numbers, _ or -");
		}
		var playerId = Number(options.playerId);
		if (!Number.isInteger(playerId) || playerId < 0 || playerId > 3) {
			throw new RangeError("Player number must be from 1 to 4");
		}

		this.core = core;
		this.sio = core.sio;
		this.room = options.room;
		this.playerId = playerId;
		this.sessionId = options.sessionId || randomId();
		this.sequence = 0;
		this.romIdentity = options.romIdentity || null;
		this.channelFactory = options.BroadcastChannel || root.BroadcastChannel;
		this.setTimeout = options.setTimeout || root.setTimeout.bind(root);
		this.clearTimeout = options.clearTimeout || root.clearTimeout.bind(root);
		this.setInterval = options.setInterval || root.setInterval.bind(root);
		this.clearInterval = options.clearInterval || root.clearInterval.bind(root);
		this.now = options.now || Date.now;
		this.channel = null;
		this.peers = new Map();
		this.conflicts = new Set();
		this.incompatiblePeers = new Map();
		this.heartbeatTimer = null;
		this.reaperTimer = null;
		this.pendingRound = null;
		this.pendingNormalRound = null;
		this.masterWaitTimer = null;
		this.normalReadyPeers = new Map();
		this.uartReadyPeers = new Map();
		this.connected = false;
		this.disconnected = false;
		this.onStatus = null;
		this.status = "尚未连接";
	}

	LocalLink.prototype.resolveRomIdentity = function () {
		if (this.romIdentity) {
			return Promise.resolve(this.romIdentity);
		}
		var core = this.core;
		if (core.saveRomIdentity) {
			return Promise.resolve(core.saveRomIdentity);
		}
		if (core.saveRomIdentityReady) {
			return Promise.resolve(core.saveRomIdentityReady).then(function (identity) {
				if (!identity) {
					throw new Error("Could not identify the loaded game for link play");
				}
				return identity;
			});
		}
		var stateSlots = root.GameBoyAdvanceStateSlots;
		if (stateSlots && typeof stateSlots.identifyRom == "function") {
			return stateSlots.identifyRom(core.mmu.cart);
		}
		return Promise.reject(
			new Error("A full game fingerprint is required for link play")
		);
	};

	LocalLink.prototype.connect = function () {
		if (this.disconnected) {
			return Promise.reject(new Error("This link connection was closed"));
		}
		if (this.connected) {
			return Promise.resolve(this);
		}
		if (typeof this.channelFactory != "function") {
			return Promise.reject(
				new Error("This browser does not support local link channels")
			);
		}
		var self = this;
		return this.resolveRomIdentity().then(function (identity) {
			if (self.disconnected) {
				throw new Error("This link connection was closed");
			}
			self.romIdentity = identity;
			self.channel = new self.channelFactory("gbajs2-link-v" + PROTOCOL_VERSION + ":" + self.room);
			self.channel.onmessage = function (event) {
				self.receive(event && event.data);
			};
			self.connected = true;
			self.sio.setLinkLayer(self);
			self.send("hello", { reply: false });
			self.heartbeatTimer = self.setInterval(function () {
				self.send("hello", { reply: false });
			}, HEARTBEAT_MS);
			self.reaperTimer = self.setInterval(function () {
				self.expirePeers();
			}, HEARTBEAT_MS);
			self.refreshStatus();
			return self;
		});
	};

	LocalLink.prototype.send = function (type, fields) {
		if (!this.channel || !this.connected) {
			return false;
		}
		var message = Object.assign(
			{
				version: PROTOCOL_VERSION,
				type: type,
				room: this.room,
				sessionId: this.sessionId,
				playerId: this.playerId,
				sioMode: this.sio ? this.sio.mode : null,
				romIdentity: this.romIdentity,
				sentAt: this.now()
			},
			fields || {}
		);
		try {
			this.channel.postMessage(message);
			return true;
		} catch (error) {
			this.setStatus("本机联机消息发送失败");
			return false;
		}
	};

	LocalLink.prototype.receive = function (message) {
		if (
			!message ||
			message.version !== PROTOCOL_VERSION ||
			message.room !== this.room ||
			message.sessionId === this.sessionId ||
			typeof message.sessionId !== "string" ||
			message.sessionId.length > 64 ||
			!Number.isInteger(message.playerId) ||
			message.playerId < 0 ||
			message.playerId > 3
		) {
			return;
		}
		if (message.type === "bye") {
			this.peers.delete(message.sessionId);
			this.conflicts.delete(message.sessionId);
			this.incompatiblePeers.delete(message.sessionId);
			this.normalReadyPeers.delete(message.sessionId);
			this.uartReadyPeers.delete(message.sessionId);
			this.refreshUARTCTS();
			this.refreshStatus();
			return;
		}
		if (message.romIdentity !== this.romIdentity) {
			this.peers.delete(message.sessionId);
			this.normalReadyPeers.delete(message.sessionId);
			this.uartReadyPeers.delete(message.sessionId);
			this.refreshUARTCTS();
			this.incompatiblePeers.set(message.sessionId, {
				lastSeen: this.now()
			});
			this.refreshStatus();
			if (message.type === "hello" && !message.reply) {
				this.send("hello", { reply: true });
			}
			return;
		}
		if (message.type === "hello") {
			this.receiveHello(message);
			return;
		}
		if (
			message.type === "multi-start" ||
			message.type === "multi-data" ||
			message.type === "multi-result" ||
			message.type === "multi-cancel" ||
			message.type === "normal-ready" ||
			message.type === "normal-start" ||
			message.type === "normal-data" ||
			message.type === "normal-result" ||
			message.type === "sio-mode" ||
			message.type === "normal-cancel" ||
			message.type === "uart-ready" ||
			message.type === "uart-byte"
		) {
			var peer = this.peers.get(message.sessionId);
			if (
				!peer ||
				peer.playerId !== message.playerId ||
				this.conflicts.has(message.sessionId)
			) {
				return;
			}
			var previousMode = peer.sioMode;
			if (this.isValidSioMode(message.sioMode)) {
				peer.sioMode = message.sioMode;
				if (message.type === "sio-mode") {
					this.normalReadyPeers.delete(message.sessionId);
				}
			}
			if (
				previousMode === this.sio.SIO_UART &&
				peer.sioMode !== this.sio.SIO_UART
			) {
				this.uartReadyPeers.delete(message.sessionId);
				this.refreshUARTCTS();
			}
		}
		if (message.type === "sio-mode") {
			this.receiveSioMode(message);
			return;
		}
		if (message.type === "multi-start") {
			this.receiveMultiplayerStart(message);
			return;
		}
		if (message.type === "multi-data") {
			this.receiveMultiplayerData(message);
			return;
		}
		if (message.type === "multi-result") {
			var master = this.peers.get(message.sessionId);
			if (!master || master.playerId !== 0 || this.conflicts.has(message.sessionId)) {
				return;
			}
			this.receiveMultiplayerResult(message);
			return;
		}
		if (message.type === "multi-cancel") {
			this.receiveMultiplayerCancel(message);
			return;
		}
		if (message.type === "normal-ready") {
			this.receiveNormalReady(message);
			return;
		}
		if (message.type === "normal-start") {
			this.receiveNormalStart(message);
			return;
		}
		if (message.type === "normal-data") {
			this.receiveNormalData(message);
			return;
		}
		if (message.type === "normal-result") {
			this.receiveNormalResult(message);
			return;
		}
		if (message.type === "normal-cancel") {
			this.receiveNormalCancel(message);
			return;
		}
		if (message.type === "uart-ready") {
			this.receiveUARTReady(message);
			return;
		}
		if (message.type === "uart-byte") {
			this.receiveUARTByte(message);
		}
	};

	LocalLink.prototype.receiveHello = function (message) {
		var previous = this.peers.get(message.sessionId);
		var nextSioMode = this.isValidSioMode(message.sioMode)
			? message.sioMode
			: undefined;
		var collided = message.playerId === this.playerId;
		for (var iterator = this.peers.values(), next = iterator.next(); !next.done; next = iterator.next()) {
			if (next.value.playerId === message.playerId && next.value.sessionId !== message.sessionId) {
				this.conflicts.add(next.value.sessionId);
				collided = true;
			}
		}
		this.peers.set(message.sessionId, {
			sessionId: message.sessionId,
			playerId: message.playerId,
			sioMode: nextSioMode,
			lastSeen: this.now()
		});
		if (
			previous &&
			previous.sioMode === this.sio.SIO_UART &&
			nextSioMode !== this.sio.SIO_UART
		) {
			this.uartReadyPeers.delete(message.sessionId);
		}
		this.incompatiblePeers.delete(message.sessionId);
		if (collided) {
			this.conflicts.add(message.sessionId);
		} else {
			this.conflicts.delete(message.sessionId);
		}
		this.refreshUARTCTS();
		if (!message.reply) {
			this.send("hello", { reply: true });
		}
		if (nextSioMode === this.sio.SIO_UART && this.sio.mode === this.sio.SIO_UART) {
			this.sendUARTReady(message.sessionId);
		}
		this.refreshStatus();
		if (
			this.connected &&
			this.sio &&
			(this.sio.mode === this.sio.SIO_NORMAL_8 ||
				this.sio.mode === this.sio.SIO_NORMAL_32) &&
			this.sio.normal.busy &&
			!this.sio.normal.internalClock &&
			!this.conflicts.has(message.sessionId)
		) {
			this.sendNormalReady(message.sessionId);
		}
	};

	LocalLink.prototype.expirePeers = function () {
		var now = this.now();
		var expired = [];
		this.peers.forEach(function (peer, sessionId) {
			if (now - peer.lastSeen > PEER_TIMEOUT_MS) {
				expired.push(sessionId);
			}
		});
		this.incompatiblePeers.forEach(function (peer, sessionId) {
			if (now - peer.lastSeen > PEER_TIMEOUT_MS) {
				expired.push(sessionId);
			}
		});
		for (var i = 0; i < expired.length; ++i) {
			this.peers.delete(expired[i]);
			this.conflicts.delete(expired[i]);
			this.incompatiblePeers.delete(expired[i]);
			this.normalReadyPeers.delete(expired[i]);
			this.uartReadyPeers.delete(expired[i]);
		}
		if (expired.length) {
			this.refreshUARTCTS();
			this.refreshStatus();
		}
	};

	LocalLink.prototype.connectedPlayerIds = function () {
		var ids = [this.playerId];
		this.peers.forEach(function (peer, sessionId) {
			if (!this.conflicts.has(sessionId)) {
				ids.push(peer.playerId);
			}
		}, this);
		ids.sort(function (a, b) { return a - b; });
		return ids;
	};

	LocalLink.prototype.setStatus = function (message) {
		this.status = message;
		if (typeof this.onStatus == "function") {
			this.onStatus(message, this);
		}
	};

	LocalLink.prototype.refreshStatus = function () {
		if (this.disconnected) {
			return;
		}
		if (this.conflicts.size) {
			this.setStatus("玩家编号冲突，请为每个标签选择不同编号");
			return;
		}
		if (this.incompatiblePeers.size) {
			this.setStatus("房间内有游戏 ROM 不匹配的玩家，未连接这些设备");
			return;
		}
		var count = this.peers.size + 1;
		this.setStatus(
			count > 1
				? "已连接 " + count + " 个本机实例 · 玩家 " + (this.playerId + 1)
				: "等待同房间的其他玩家 · 玩家 " + (this.playerId + 1)
		);
	};

	LocalLink.prototype.setBaud = function () {};

	LocalLink.prototype.isValidSioMode = function (mode) {
		return mode === 0 || mode === 1 || mode === 2 || mode === 3 || mode === 8 || mode === 12;
	};

	LocalLink.prototype.setSioMode = function (mode) {
		if (this.isValidSioMode(mode)) {
			this.send("sio-mode", { sioMode: mode });
		}
	};

	LocalLink.prototype.receiveSioMode = function (message) {
		if (message.sioMode !== this.sio.SIO_UART) {
			this.uartReadyPeers.delete(message.sessionId);
			this.refreshUARTCTS();
			return;
		}
		if (this.sio.mode === this.sio.SIO_UART) {
			this.sendUARTReady(message.sessionId);
		}
	};

	LocalLink.prototype.uartPeers = function () {
		var peers = [];
		this.peers.forEach(function (peer, sessionId) {
			if (
				peer.sioMode === this.sio.SIO_UART &&
				!this.conflicts.has(sessionId)
			) {
				peers.push(peer);
			}
		}, this);
		return peers;
	};

	LocalLink.prototype.sendUARTReady = function (targetSessionId) {
		if (!this.connected || !this.sio) {
			return false;
		}
		var peer;
		if (typeof targetSessionId === "string") {
			peer = this.peers.get(targetSessionId);
			if (
				!peer ||
				peer.sioMode !== this.sio.SIO_UART ||
				this.conflicts.has(targetSessionId)
			) {
				return false;
			}
		} else {
			var peers = this.uartPeers();
			if (peers.length !== 1) {
				return false;
			}
			peer = peers[0];
		}
		return this.send("uart-ready", {
			targetSessionId: peer.sessionId,
			targetPlayerId: peer.playerId,
			ready:
				typeof this.sio.isUARTReceiveReady === "function" &&
				this.sio.isUARTReceiveReady()
		});
	};

	LocalLink.prototype.receiveUARTReady = function (message) {
		var peer = this.peers.get(message.sessionId);
		if (
			!peer ||
			peer.sioMode !== this.sio.SIO_UART ||
			message.targetSessionId !== this.sessionId ||
			message.targetPlayerId !== this.playerId ||
			typeof message.ready !== "boolean"
		) {
			return;
		}
		this.uartReadyPeers.set(message.sessionId, message.ready);
		this.refreshUARTCTS();
	};

	LocalLink.prototype.refreshUARTCTS = function () {
		if (!this.sio || typeof this.sio.setUARTCTS !== "function") {
			return;
		}
		var peers = this.uartPeers();
		var ready =
			this.sio.mode === this.sio.SIO_UART &&
			peers.length === 1 &&
			this.uartReadyPeers.get(peers[0].sessionId) === true;
		this.sio.setUARTCTS(ready);
	};

	LocalLink.prototype.sendUARTByte = function (value, frame) {
		if (
			!this.connected ||
			!this.sio ||
			this.sio.mode !== this.sio.SIO_UART ||
			!Number.isInteger(value) ||
			value < 0 ||
			value > 0xff ||
			!frame ||
			this.sio.BAUD.indexOf(frame.baud) < 0 ||
			(frame.dataBits !== 7 && frame.dataBits !== 8) ||
			typeof frame.parityEnabled !== "boolean" ||
			typeof frame.oddParity !== "boolean"
		) {
			return false;
		}
		var peers = this.uartPeers();
		if (peers.length !== 1) {
			return false;
		}
		var peer = peers[0];
		return this.send("uart-byte", {
			targetSessionId: peer.sessionId,
			targetPlayerId: peer.playerId,
			value: value,
			baud: frame.baud,
			dataBits: frame.dataBits,
			parityEnabled: frame.parityEnabled,
			oddParity: frame.oddParity
		});
	};

	LocalLink.prototype.receiveUARTByte = function (message) {
		var peers = this.uartPeers();
		var peer = this.peers.get(message.sessionId);
		if (
			!this.sio ||
			this.sio.mode !== this.sio.SIO_UART ||
			peers.length !== 1 ||
			!peer ||
			peers[0].sessionId !== message.sessionId ||
			message.targetSessionId !== this.sessionId ||
			message.targetPlayerId !== this.playerId ||
			!Number.isInteger(message.value) ||
			message.value < 0 ||
			message.value > 0xff ||
			this.sio.BAUD.indexOf(message.baud) < 0 ||
			(message.dataBits !== 7 && message.dataBits !== 8) ||
			typeof message.parityEnabled !== "boolean" ||
			typeof message.oddParity !== "boolean"
		) {
			return;
		}
		var control = this.sio.uart.control;
		var localBaud = this.sio.BAUD[control & 0x0003];
		var localDataBits = control & 0x0080 ? 8 : 7;
		var localParityEnabled = !!(control & 0x0200);
		var status = {};
		if (
			message.baud !== localBaud ||
			message.dataBits !== localDataBits ||
			message.parityEnabled !== localParityEnabled
		) {
			status.framingError = true;
		} else if (
			localParityEnabled &&
			message.oddParity !== !!(control & 0x0008)
		) {
			status.parityError = true;
		}
		this.sio.receiveUARTByte(message.value, status);
	};

	LocalLink.prototype.normalTransferCycles = function (mode, baud) {
		var bitCount = mode === this.sio.SIO_NORMAL_32 ? 32 : 8;
		return this.sio.NORMAL_TRANSFER_CYCLES_PER_BIT[baud] * bitCount;
	};

	LocalLink.prototype.normalMask = function (mode) {
		return mode === this.sio.SIO_NORMAL_32 ? 0xffffffff : 0x00ff;
	};

	LocalLink.prototype.validNormalValue = function (mode, value) {
		return (
			Number.isInteger(value) &&
			value >= 0 &&
			value <= this.normalMask(mode)
		);
	};

	LocalLink.prototype.isNormalPeerReady = function (mode) {
		if (
			mode !== this.sio.SIO_NORMAL_8 &&
			mode !== this.sio.SIO_NORMAL_32
		) {
			return false;
		}
		var now = this.now();
		var ready = false;
		this.normalReadyPeers.forEach(function (entry, sessionId) {
			var peer = this.peers.get(sessionId);
			if (
				peer &&
				!this.conflicts.has(sessionId) &&
				entry.mode === mode &&
				now - entry.lastSeen <= TRANSFER_TIMEOUT_MS
			) {
				ready = true;
			}
		}, this);
		return ready;
	};

	LocalLink.prototype.sendNormalReady = function (targetSessionId) {
		if (
			!this.sio ||
			!this.sio.normal.busy ||
			this.sio.normal.internalClock ||
			(this.sio.mode !== this.sio.SIO_NORMAL_8 &&
				this.sio.mode !== this.sio.SIO_NORMAL_32)
		) {
			return false;
		}
		return this.send("normal-ready", {
			targetSessionId: targetSessionId,
			mode: this.sio.mode,
			baud: this.sio.normal.baud
		});
	};

	LocalLink.prototype.createNormalRound = function (options) {
		return {
			id: options.id,
			isMaster: options.isMaster,
			mode: options.mode,
			baud: options.baud,
			cycles: options.cycles,
			masterSessionId: options.masterSessionId,
			masterPlayerId: options.masterPlayerId,
			peerSessionId: options.peerSessionId,
			peerPlayerId: options.peerPlayerId,
			masterSend: options.masterSend >>> 0,
			peerSend:
				options.peerSend === null || options.peerSend === undefined
					? null
					: options.peerSend >>> 0,
				deadline: this.core.cpu.cycles + options.cycles,
			deadlineReached: false,
			timedOut: false,
			result: null,
			timeoutId: null
		};
	};

	LocalLink.prototype.startNormalTransfer = function (options) {
		if (
			!this.connected ||
			this.conflicts.size ||
			!options ||
			(options.mode !== this.sio.SIO_NORMAL_8 &&
				options.mode !== this.sio.SIO_NORMAL_32)
		) {
			return null;
		}
		if (!options.internalClock) {
			this.peers.forEach(
				function (peer, sessionId) {
					if (!this.conflicts.has(sessionId)) {
						this.sendNormalReady(sessionId);
					}
				},
				this
			);
			return { handled: true, delayCycles: 0 };
		}
		if (this.pendingNormalRound) {
			return { handled: true, delayCycles: 0 };
		}
		var candidates = [];
		this.peers.forEach(function (peer, sessionId) {
			if (
				!this.conflicts.has(sessionId) &&
				(peer.sioMode === undefined || peer.sioMode === options.mode)
			) {
				candidates.push(peer);
			}
		}, this);
		candidates.sort(function (a, b) {
			return a.playerId - b.playerId;
		});
		if (!candidates.length) {
			return null;
		}
		var candidate = candidates[0];
		for (var i = 0; i < candidates.length; ++i) {
			var ready = this.normalReadyPeers.get(candidates[i].sessionId);
			if (
				ready &&
				this.now() - ready.lastSeen <= TRANSFER_TIMEOUT_MS &&
				ready.mode === options.mode
			) {
				candidate = candidates[i];
				break;
			}
		}
		var round = this.createNormalRound({
			id: this.sessionId + ":normal:" + ++this.sequence,
			isMaster: true,
			mode: options.mode,
			baud: options.baud,
			cycles: options.cycles,
			masterSessionId: this.sessionId,
			masterPlayerId: this.playerId,
			peerSessionId: candidate.sessionId,
			peerPlayerId: candidate.playerId,
			masterSend: options.send,
			peerSend: null
		});
		this.normalReadyPeers.delete(candidate.sessionId);
		this.pendingNormalRound = round;
		this.sendNormalStart(round);
		this.armNormalRoundTimeout(round);
		return { handled: true, delayCycles: options.cycles };
	};

	LocalLink.prototype.sendNormalStart = function (round) {
		return this.send("normal-start", {
			roundId: round.id,
			targetSessionId: round.peerSessionId,
			targetPlayerId: round.peerPlayerId,
			mode: round.mode,
			baud: round.baud,
			send: round.masterSend,
			cycles: round.cycles
		});
	};

	LocalLink.prototype.receiveNormalReady = function (message) {
		if (
			message.targetSessionId !== this.sessionId ||
			(message.mode !== this.sio.SIO_NORMAL_8 &&
				message.mode !== this.sio.SIO_NORMAL_32) ||
			!Number.isInteger(message.baud) ||
			message.baud < 0 ||
			message.baud > 1
		) {
			return;
		}
		this.normalReadyPeers.set(message.sessionId, {
			mode: message.mode,
			baud: message.baud,
			lastSeen: this.now()
		});
		var round = this.pendingNormalRound;
		if (
			!round ||
			!round.isMaster ||
			round.peerSessionId !== message.sessionId ||
			round.mode !== message.mode
		) {
			return;
		}
		this.sendNormalStart(round);
		if (round.deadlineReached) {
			this.completeNormalRound(round, true);
		}
	};

	LocalLink.prototype.receiveNormalStart = function (message) {
		if (
			!this.sio ||
			message.targetSessionId !== this.sessionId ||
			message.targetPlayerId !== this.playerId ||
			(this.sio.mode !== this.sio.SIO_NORMAL_8 &&
				this.sio.mode !== this.sio.SIO_NORMAL_32) ||
			message.mode !== this.sio.mode ||
			!this.sio.normal.busy ||
			this.sio.normal.internalClock ||
			!Number.isInteger(message.baud) ||
			message.baud < 0 ||
			message.baud > 1 ||
			!this.validNormalValue(message.mode, message.send) ||
			typeof message.roundId !== "string" ||
			message.roundId.length > 128
		) {
			return;
		}
		if (this.pendingNormalRound) {
			var existing = this.pendingNormalRound;
			if (!existing.isMaster && existing.id === message.roundId) {
				this.sendNormalData(existing);
			}
			return;
		}
		var cycles = this.normalTransferCycles(message.mode, message.baud);
		var peer = this.peers.get(message.sessionId);
		if (!peer) {
			return;
		}
		var round = this.createNormalRound({
			id: message.roundId,
			isMaster: false,
			mode: message.mode,
			baud: message.baud,
			cycles: cycles,
			masterSessionId: message.sessionId,
			masterPlayerId: message.playerId,
			peerSessionId: this.sessionId,
			peerPlayerId: this.playerId,
			masterSend: message.send,
			peerSend: this.sio.normal.send
		});
		this.pendingNormalRound = round;
		this.sio.beginLinkedNormalTransfer({
			mode: message.mode,
			baud: message.baud,
			send: this.sio.normal.send,
			cycles: cycles
		});
		this.sendNormalData(round);
		this.armNormalRoundTimeout(round);
	};

	LocalLink.prototype.sendNormalData = function (round) {
		return this.send("normal-data", {
			roundId: round.id,
			mode: round.mode,
			baud: round.baud,
			send: round.peerSend
		});
	};

	LocalLink.prototype.receiveNormalData = function (message) {
		var round = this.pendingNormalRound;
		if (
			!round ||
			!round.isMaster ||
			message.sessionId !== round.peerSessionId ||
			message.roundId !== round.id ||
			message.mode !== round.mode ||
			message.baud !== round.baud ||
			!this.validNormalValue(round.mode, message.send)
		) {
			return;
		}
		round.peerSend = message.send >>> 0;
		if (round.deadlineReached) {
			this.completeNormalRound(round, true);
		}
	};

	LocalLink.prototype.receiveNormalResult = function (message) {
		var round = this.pendingNormalRound;
		if (
			!round ||
			round.isMaster ||
			message.sessionId !== round.masterSessionId ||
			message.roundId !== round.id ||
			message.targetSessionId !== this.sessionId ||
			message.targetPlayerId !== this.playerId ||
			message.mode !== round.mode ||
			message.baud !== round.baud ||
			!this.validNormalValue(round.mode, message.value)
		) {
			return;
		}
		round.result = { value: message.value >>> 0 };
		if (round.deadlineReached || this.core.cpu.cycles >= round.deadline) {
			this.finishNormalSlaveRound(round, true);
		}
	};

	LocalLink.prototype.receiveNormalCancel = function (message) {
		var round = this.pendingNormalRound;
		if (
			round &&
			((message.roundId && message.roundId === round.id) ||
				(message.targetSessionId === this.sessionId &&
					round.peerSessionId === message.sessionId))
		) {
			this.clearNormalRound(round);
			if (this.sio && this.sio.normal.busy) {
				this.sio.cancelNormalTransfer();
			}
		}
		this.normalReadyPeers.delete(message.sessionId);
	};

	LocalLink.prototype.armNormalRoundTimeout = function (round) {
		var self = this;
		round.timeoutId = this.setTimeout(function () {
			if (self.pendingNormalRound !== round) {
				return;
			}
			round.timedOut = true;
			if (round.isMaster && round.peerSend === null) {
				self.send("normal-result", {
					roundId: round.id,
					targetSessionId: round.peerSessionId,
					targetPlayerId: round.peerPlayerId,
					mode: round.mode,
					baud: round.baud,
					value: round.masterSend
				});
			}
			if (self.core.cpu.cycles >= round.deadline) {
				if (round.isMaster) {
					self.completeNormalRound(round, true);
				} else if (round.result) {
					self.finishNormalSlaveRound(round, true);
				} else {
					self.clearNormalRound(round);
					if (self.sio) {
						self.sio.completeNormalTransfer(self.normalMask(round.mode));
					}
				}
			}
		}, TRANSFER_TIMEOUT_MS);
	};

	LocalLink.prototype.clearNormalRound = function (round) {
		if (round.timeoutId !== null) {
			this.clearTimeout(round.timeoutId);
		}
		if (this.pendingNormalRound === round) {
			this.pendingNormalRound = null;
		}
	};

	LocalLink.prototype.finishNormalSlaveRound = function (round, direct) {
		if (this.pendingNormalRound !== round || round.isMaster) {
			return false;
		}
		var value = round.result
			? round.result.value
			: this.normalMask(round.mode);
		this.clearNormalRound(round);
		if (direct && this.sio) {
			this.sio.completeNormalTransfer(value);
			return true;
		}
		return { value: value };
	};

	LocalLink.prototype.completeNormalRound = function (round, direct) {
		if (this.pendingNormalRound !== round || !round.isMaster) {
			return false;
		}
		var masterValue =
			round.peerSend === null
				? this.normalMask(round.mode)
				: round.peerSend >>> 0;
		this.send("normal-result", {
			roundId: round.id,
			targetSessionId: round.peerSessionId,
			targetPlayerId: round.peerPlayerId,
			mode: round.mode,
			baud: round.baud,
			value: round.masterSend
		});
		this.normalReadyPeers.delete(round.peerSessionId);
		this.clearNormalRound(round);
		if (direct && this.sio) {
			this.sio.completeNormalTransfer(masterValue);
			return true;
		}
		return { value: masterValue };
	};

	LocalLink.prototype.finishNormalTransfer = function () {
		var round = this.pendingNormalRound;
		if (!round) {
			return undefined;
		}
		round.deadlineReached = true;
		if (round.isMaster) {
			if (round.peerSend === null && !round.timedOut) {
				return null;
			}
			return this.completeNormalRound(round, false);
		}
		if (round.result) {
			return this.finishNormalSlaveRound(round, false);
		}
		if (round.timedOut) {
			return this.finishNormalSlaveRound(round, false);
		}
		return null;
	};

	LocalLink.prototype.cancelNormalTransfer = function () {
		var round = this.pendingNormalRound;
		this.send(
			"normal-cancel",
			round
				? { roundId: round.id }
				: { targetSessionId: this.sessionId }
		);
		if (round) {
			this.clearNormalRound(round);
		}
		this.normalReadyPeers.clear();
	};

	LocalLink.prototype.startMultiplayerTransfer = function (options) {
		if (!this.connected || this.conflicts.size) {
			return null;
		}
		var ids = this.connectedPlayerIds();
		if (ids.length < 2 || ids.indexOf(0) < 0) {
			return null;
		}
		if (this.pendingRound) {
			return { handled: true, delayCycles: 0 };
		}
		if (this.playerId !== 0) {
			// In multiplayer mode player zero supplies the clock. Slaves wait for
			// that transfer-start signal instead of inventing a local deadline.
			this.masterWaitTimer = this.setTimeout(function () {
				this.masterWaitTimer = null;
				if (this.pendingRound || !this.sio || !this.sio.multiplayer.busy) {
					return;
				}
				this.sio.completeMultiplayerTransfer({
					states: [0xffff, 0xffff, 0xffff, 0xffff],
					playerId: this.playerId,
					error: true
				});
			}.bind(this), TRANSFER_TIMEOUT_MS);
			return { handled: true, delayCycles: 0 };
		}

		var roundId = this.sessionId + ":" + (++this.sequence);
		var round = this.createRound(roundId, ids, options.baud, options.cycles);
		round.data[this.playerId] = options.send & 0xffff;
		this.pendingRound = round;
		this.send("multi-start", {
			roundId: roundId,
			participants: ids,
			baud: options.baud & 3,
			send: options.send & 0xffff,
			cycles: options.cycles
		});
		this.armRoundTimeout(round);
		return { handled: true, delayCycles: options.cycles };
	};

	LocalLink.prototype.createRound = function (roundId, participants, baud, cycles) {
		return {
			id: roundId,
			participants: participants.slice(),
			baud: baud & 3,
			cycles: Math.max(0, cycles | 0),
			deadline: this.core.cpu.cycles + Math.max(0, cycles | 0),
			data: Object.create(null),
			timedOut: false,
			timeoutId: null
		};
	};

	LocalLink.prototype.armRoundTimeout = function (round) {
		var self = this;
		round.timeoutId = this.setTimeout(function () {
			if (self.pendingRound !== round) {
				return;
			}
			round.timedOut = true;
			if (self.playerId === 0) {
				var result = self.makeRoundResult(round, false);
				self.send("multi-result", {
					roundId: round.id,
					states: result.states,
					error: true
				});
			}
			if (self.core.cpu.cycles >= round.deadline) {
				self.finishRound(round, self.makeRoundResult(round, false));
			}
		}, TRANSFER_TIMEOUT_MS);
	};

	LocalLink.prototype.receiveMultiplayerStart = function (message) {
		if (
			this.playerId === 0 ||
			message.playerId !== 0 ||
			this.sio.mode !== this.sio.SIO_MULTI ||
			this.conflicts.size ||
			!Array.isArray(message.participants) ||
			message.participants.length < 2 ||
			message.participants.length > 4 ||
			message.participants.indexOf(0) < 0 ||
			message.participants.indexOf(this.playerId) < 0 ||
			new Set(message.participants).size !== message.participants.length ||
			message.participants.some(function (id) {
				return !Number.isInteger(id) || id < 0 || id > 3;
			}) ||
			!Number.isInteger(message.baud) ||
			message.baud < 0 ||
			message.baud > 3 ||
			!Number.isInteger(message.send) ||
			message.send < 0 ||
			message.send > 0xffff ||
			typeof message.roundId !== "string" ||
			message.roundId.length > 128
		) {
			return;
		}
		if (this.pendingRound) {
			return;
		}
		if (this.masterWaitTimer !== null) {
			this.clearTimeout(this.masterWaitTimer);
			this.masterWaitTimer = null;
		}
		var cycles = this.sio.MULTI_TRANSFER_CYCLES[message.baud];
		var round = this.createRound(message.roundId, message.participants, message.baud, cycles);
		round.data[0] = message.send;
		this.pendingRound = round;
		var send = this.core.io.registers[this.core.io.SIOMLT_SEND >> 1] & 0xffff;
		round.data[this.playerId] = send;
		this.sio.beginLinkedMultiplayerTransfer({
			baud: message.baud,
			playerId: this.playerId,
			send: send,
			cycles: cycles
		});
		this.send("multi-data", {
			roundId: round.id,
			baud: round.baud,
			send: send
		});
		this.armRoundTimeout(round);
	};

	LocalLink.prototype.receiveMultiplayerData = function (message) {
		var round = this.pendingRound;
		if (
			!round ||
			message.roundId !== round.id ||
			!Number.isInteger(message.playerId) ||
			round.participants.indexOf(message.playerId) < 0 ||
			message.playerId === this.playerId ||
			!Number.isInteger(message.send) ||
			message.send < 0 ||
			message.send > 0xffff ||
			message.baud !== round.baud
		) {
			return;
		}
		round.data[message.playerId] = message.send;
		var complete = round.participants.every(function (id) {
			return Object.prototype.hasOwnProperty.call(round.data, id);
		});
		if (complete && round.deadlineReached) {
			this.finishMultiplayerTransfer();
		}
	};

	LocalLink.prototype.receiveMultiplayerResult = function (message) {
		var round = this.pendingRound;
		if (
			!round ||
			message.roundId !== round.id ||
			!Array.isArray(message.states) ||
			message.states.length !== 4 ||
			message.states.some(function (state) {
				return !Number.isInteger(state) || state < 0 || state > 0xffff;
			})
		) {
			return;
		}
		round.result = {
			states: message.states.slice(),
			playerId: this.playerId,
			error: !!message.error
		};
		if (round.deadlineReached || this.core.cpu.cycles >= round.deadline) {
			this.finishRound(round, round.result);
		}
	};

	LocalLink.prototype.makeRoundResult = function (round, forceError) {
		var states = [0xffff, 0xffff, 0xffff, 0xffff];
		var missing = false;
		for (var i = 0; i < round.participants.length; ++i) {
			var id = round.participants[i];
			if (Object.prototype.hasOwnProperty.call(round.data, id)) {
				states[id] = round.data[id] & 0xffff;
			} else {
				missing = true;
			}
		}
		return {
			states: states,
			playerId: this.playerId,
			error: !!forceError || missing
		};
	};

	LocalLink.prototype.finishMultiplayerTransfer = function () {
		var round = this.pendingRound;
		if (!round) {
			return undefined;
		}
		round.deadlineReached = true;
		if (round.result) {
			var receivedResult = round.result;
			this.finishRound(round, receivedResult);
			return receivedResult;
		}
		var complete = round.participants.every(function (id) {
			return Object.prototype.hasOwnProperty.call(round.data, id);
		});
		if (!complete && !round.timedOut) {
			return null;
		}
		var result = round.result || this.makeRoundResult(round, round.timedOut);
		if (this.playerId === 0) {
			this.send("multi-result", {
				roundId: round.id,
				states: result.states,
				error: result.error
			});
		}
		this.finishRound(round, result);
		return result;
	};

	LocalLink.prototype.receiveMultiplayerCancel = function (message) {
		var round = this.pendingRound;
		if (!round || message.roundId !== round.id) {
			return;
		}
		if (round.timeoutId !== null) {
			this.clearTimeout(round.timeoutId);
		}
		this.pendingRound = null;
		if (this.sio && this.sio.multiplayer.busy) {
			this.sio.completeMultiplayerTransfer(
				this.makeRoundResult(round, true)
			);
		}
	};

	LocalLink.prototype.cancelMultiplayerTransfer = function () {
		var round = this.pendingRound;
		if (round) {
			this.send("multi-cancel", { roundId: round.id });
			if (round.timeoutId !== null) {
				this.clearTimeout(round.timeoutId);
			}
			this.pendingRound = null;
		}
		if (this.masterWaitTimer !== null) {
			this.clearTimeout(this.masterWaitTimer);
			this.masterWaitTimer = null;
		}
	};

	LocalLink.prototype.finishRound = function (round, result) {
		if (this.pendingRound !== round) {
			return false;
		}
		if (round.timeoutId !== null) {
			this.clearTimeout(round.timeoutId);
		}
		this.pendingRound = null;
		if (this.sio) {
			this.sio.completeMultiplayerTransfer(result);
		}
		return true;
	};

	LocalLink.prototype.detachSIO = function (sio) {
		if (this.sio !== sio) {
			return;
		}
		var pending = this.pendingRound;
		if (pending && pending.timeoutId !== null) {
			this.clearTimeout(pending.timeoutId);
		}
		this.pendingRound = null;
		if (this.masterWaitTimer !== null) {
			this.clearTimeout(this.masterWaitTimer);
			this.masterWaitTimer = null;
		}
		if (
			this.pendingNormalRound &&
			this.pendingNormalRound.timeoutId !== null
		) {
			this.clearTimeout(this.pendingNormalRound.timeoutId);
		}
		this.pendingNormalRound = null;
		this.normalReadyPeers.clear();
		this.uartReadyPeers.clear();
		if (sio.multiplayer.busy && sio.mode === sio.SIO_MULTI) {
			sio.nextEvent = sio.core.cpu.cycles + sio.MULTI_TRANSFER_CYCLES[sio.multiplayer.baud];
			sio.core.irq.pollNextEvent();
		}
		if (
			sio.normal.busy &&
			sio.normal.internalClock &&
			(sio.mode === sio.SIO_NORMAL_8 || sio.mode === sio.SIO_NORMAL_32) &&
			(!sio.nextEvent || sio.nextEvent <= sio.core.cpu.cycles)
		) {
			sio.nextEvent =
				sio.core.cpu.cycles +
				this.normalTransferCycles(sio.mode, sio.normal.baud);
			sio.core.irq.pollNextEvent();
		}
		if (typeof sio.setUARTCTS == "function") {
			sio.setUARTCTS(false);
		}
		this.sio = null;
	};

	LocalLink.prototype.onStateRestore = function () {
		this.disconnect("状态恢复后已断开联机");
	};

	LocalLink.prototype.disconnect = function (message) {
		if (this.disconnected) {
			return;
		}
		this.send("bye");
		this.disconnected = true;
		this.connected = false;
		if (this.heartbeatTimer !== null) {
			this.clearInterval(this.heartbeatTimer);
			this.heartbeatTimer = null;
		}
		if (this.reaperTimer !== null) {
			this.clearInterval(this.reaperTimer);
			this.reaperTimer = null;
		}
		if (this.pendingRound && this.pendingRound.timeoutId !== null) {
			this.clearTimeout(this.pendingRound.timeoutId);
		}
		this.pendingRound = null;
		if (
			this.pendingNormalRound &&
			this.pendingNormalRound.timeoutId !== null
		) {
			this.clearTimeout(this.pendingNormalRound.timeoutId);
		}
		this.pendingNormalRound = null;
		this.normalReadyPeers.clear();
		this.uartReadyPeers.clear();
		if (this.masterWaitTimer !== null) {
			this.clearTimeout(this.masterWaitTimer);
			this.masterWaitTimer = null;
		}
		var channel = this.channel;
		this.channel = null;
		if (channel) {
			channel.onmessage = null;
			channel.close();
		}
		if (this.sio && this.sio.linkLayer === this) {
			this.sio.setLinkLayer(null);
		}
		this.setStatus(message || "已断开本机联机");
	};

	root.GameBoyAdvanceLocalLink = LocalLink;
})(typeof window != "undefined" ? window : globalThis);
