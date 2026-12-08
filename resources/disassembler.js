(function (root) {
	var ARM_DATA_OPERATIONS = [
		"AND", "EOR", "SUB", "RSB", "ADD", "ADC", "SBC", "RSC",
		"TST", "TEQ", "CMP", "CMN", "ORR", "MOV", "BIC", "MVN"
	];
	var CONDITIONS = [
		"EQ", "NE", "CS", "CC", "MI", "PL", "VS", "VC",
		"HI", "LS", "GE", "LT", "GT", "LE", "", "NV"
	];
	var THUMB_ALU_OPERATIONS = [
		"ANDS", "EORS", "LSLS", "LSRS", "ASRS", "ADCS", "SBCS", "RORS",
		"TST", "NEGS", "CMP", "CMN", "ORRS", "MULS", "BICS", "MVNS"
	];
	var THUMB_CONDITIONS = [
		"EQ", "NE", "CS", "CC", "MI", "PL", "VS", "VC",
		"HI", "LS", "GE", "LT", "GT", "LE"
	];

	function register(index) {
		if (index === 13) {
			return "SP";
		}
		if (index === 14) {
			return "LR";
		}
		if (index === 15) {
			return "PC";
		}
		return "R" + index;
	}

	function hex(value) {
		return "0x" + (value >>> 0).toString(16).toUpperCase();
	}

	function signExtend(value, bits) {
		var sign = 1 << (bits - 1);
		return (value & sign) ? value - (1 << bits) : value;
	}

	function armCondition(opcode) {
		return CONDITIONS[(opcode >>> 28) & 0xf];
	}

	function suffix(base, condition, setFlags) {
		return base + condition + (setFlags ? "S" : "");
	}

	function armOperand2(opcode) {
		if (opcode & 0x02000000) {
			var immediate = opcode & 0xff;
			var rotate = ((opcode >>> 8) & 0xf) * 2;
			var value = (immediate >>> rotate) | (immediate << (32 - rotate));
			return "#" + hex(value);
		}

		var rm = register(opcode & 0xf);
		var shiftType = (opcode >>> 5) & 0x3;
		var shiftName = ["LSL", "LSR", "ASR", "ROR"][shiftType];
		if (opcode & 0x10) {
			return rm + ", " + shiftName + " " + register((opcode >>> 8) & 0xf);
		}
		var amount = (opcode >>> 7) & 0x1f;
		if (!amount && shiftType === 0) {
			return rm;
		}
		if (!amount && (shiftType === 1 || shiftType === 2)) {
			amount = 32;
		}
		if (!amount && shiftType === 3) {
			return rm + ", RRX";
		}
		return rm + ", " + shiftName + " #" + amount;
	}

	function armRegisterOffset(opcode) {
		var value = register(opcode & 0xf);
		var shiftType = (opcode >>> 5) & 0x3;
		var amount = (opcode >>> 7) & 0x1f;
		if (!amount && shiftType === 0) {
			return value;
		}
		var name = ["LSL", "LSR", "ASR", "ROR"][shiftType];
		if (!amount && (shiftType === 1 || shiftType === 2)) {
			amount = 32;
		}
		if (!amount && shiftType === 3) {
			return value + ", RRX";
		}
		return value + ", " + name + " #" + amount;
	}

	function armRegisterList(mask) {
		var registers = [];
		for (var index = 0; index < 16; ++index) {
			if (mask & (1 << index)) {
				registers.push(register(index));
			}
		}
		return "{" + registers.join(", ") + "}";
	}

	function disassembleArm(opcode, address) {
		var condition = armCondition(opcode);
		if (condition === "NV") {
			return ".word " + hex(opcode);
		}
		var rn = register((opcode >>> 16) & 0xf);
		var rd = register((opcode >>> 12) & 0xf);
		var rm = register(opcode & 0xf);
		var setFlags = !!(opcode & 0x00100000);

		if ((opcode & 0x0ffffff0) === 0x012fff10) {
			return "BX" + condition + " " + rm;
		}
		if ((opcode & 0x0f000000) === 0x0f000000) {
			return "SWI" + condition + " #" + hex(opcode & 0x00ffffff);
		}
		if ((opcode & 0x0e000000) === 0x0a000000) {
			var branchOffset = signExtend(opcode & 0x00ffffff, 24) << 2;
			var branchTarget = (address + 8 + branchOffset) >>> 0;
			return ((opcode & 0x01000000) ? "BL" : "B") + condition + " " + hex(branchTarget);
		}
		if ((opcode & 0x0f8000f0) === 0x00800090) {
			var signedLong = !!(opcode & 0x00400000);
			var accumulate = !!(opcode & 0x00200000);
			var longName = signedLong
				? (accumulate ? "SMLAL" : "SMULL")
				: (accumulate ? "UMLAL" : "UMULL");
			return longName + condition + (setFlags ? "S" : "") + " " +
				register((opcode >>> 12) & 0xf) + ", " +
				register((opcode >>> 16) & 0xf) + ", " + rm + ", " +
				register((opcode >>> 8) & 0xf);
		}
		if ((opcode & 0x0fc000f0) === 0x00000090) {
			var multiplyName = opcode & 0x00200000 ? "MLA" : "MUL";
			var multiplyOperands = rd + ", " + rm + ", " + register((opcode >>> 8) & 0xf);
			if (opcode & 0x00200000) {
				multiplyOperands += ", " + rn;
			}
			return multiplyName + condition + (setFlags ? "S" : "") + " " + multiplyOperands;
		}
		if ((opcode & 0x0fb00ff0) === 0x01000090) {
			var swapName = opcode & 0x00400000 ? "SWPB" : "SWP";
			return swapName + condition + " " + rd + ", " + rm + ", [" + rn + "]";
		}
		if ((opcode & 0x0fbf0fff) === 0x010f0000) {
			return "MRS" + condition + " " + rd + ", " +
				((opcode & 0x00400000) ? "SPSR" : "CPSR");
		}
		if ((opcode & 0x0fb0fff0) === 0x0120f000 ||
			(opcode & 0x0fb0f000) === 0x0320f000) {
			var psrName = (opcode & 0x00400000) ? "SPSR" : "CPSR";
			var fieldMask = (opcode >>> 16) & 0xf;
			var fields = "";
			if (fieldMask & 0x8) fields += "f";
			if (fieldMask & 0x4) fields += "s";
			if (fieldMask & 0x2) fields += "x";
			if (fieldMask & 0x1) fields += "c";
			var psrSource = (opcode & 0x02000000)
				? armOperand2(opcode)
				: register(opcode & 0xf);
			return "MSR" + condition + " " + psrName +
				(fields ? "_" + fields : "") + ", " + psrSource;
		}
		if ((opcode & 0x0e000090) === 0x00000090 && ((opcode >>> 5) & 0x3)) {
			var signedType = (opcode >>> 5) & 0x3;
			var loadHalf = !!(opcode & 0x00100000);
			if ((!loadHalf && signedType !== 1) ||
				(!(opcode & 0x00400000) && (opcode & 0x00000f00))) {
				return ".word " + hex(opcode);
			}
			var halfName = signedType === 1 ? "H" : signedType === 2 ? "SB" : "SH";
			var halfOffset = opcode & 0x00400000
				? "#" + hex(((opcode >>> 4) & 0xf0) | (opcode & 0xf))
				: rm;
			var signedHalfOffset = ((opcode & 0x00800000) ? "" : "-") + halfOffset;
			var halfAddress = "[" + rn + ", " + signedHalfOffset + "]";
			if (opcode & 0x01000000) {
				if (opcode & 0x00200000) {
					halfAddress += "!";
				}
			} else {
				halfAddress = "[" + rn + "], " + ((opcode & 0x00800000) ? "" : "-") + halfOffset;
			}
			return (loadHalf ? "LDR" + halfName : "STR" + halfName) + condition + " " + rd + ", " + halfAddress;
		}
		if ((opcode & 0x0c000000) === 0x04000000) {
			var load = !!(opcode & 0x00100000);
			var byte = !!(opcode & 0x00400000);
			var preIndex = !!(opcode & 0x01000000);
			var addOffset = !!(opcode & 0x00800000);
			var writeback = !!(opcode & 0x00200000);
			var offset = opcode & 0x02000000
				? armRegisterOffset(opcode)
				: "#" + hex(opcode & 0xfff);
			var signedOffset = (addOffset ? "" : "-") + offset;
			var memory = preIndex
				? "[" + rn + ", " + signedOffset + "]" + (writeback ? "!" : "")
				: "[" + rn + "], " + signedOffset;
			var transfer = (load ? "LDR" : "STR") + (byte ? "B" : "") +
				((!preIndex && writeback) ? "T" : "") + condition;
			return transfer + " " + rd + ", " + memory;
		}
		if ((opcode & 0x0e000000) === 0x08000000) {
			var before = !!(opcode & 0x01000000);
			var up = !!(opcode & 0x00800000);
			var mode = up ? (before ? "IB" : "IA") : (before ? "DB" : "DA");
			var transferList = (opcode & 0x00100000 ? "LDM" : "STM") + mode + condition;
			var base = rn + ((opcode & 0x00200000) ? "!" : "");
			var user = opcode & 0x00400000 ? "^" : "";
			return transferList + " " + base + ", " + armRegisterList(opcode & 0xffff) + user;
		}
		if ((opcode & 0x0c000000) === 0x00000000) {
			var operation = (opcode >>> 21) & 0xf;
			var name = ARM_DATA_OPERATIONS[operation];
			var testOperation = operation >= 8 && operation <= 11;
			var operands = testOperation
				? rn + ", " + armOperand2(opcode)
				: operation === 13 || operation === 15
					? rd + ", " + armOperand2(opcode)
					: rd + ", " + rn + ", " + armOperand2(opcode);
			return suffix(name, condition, !testOperation && setFlags) + " " + operands;
		}
		return ".word " + hex(opcode);
	}

	function thumbRegisterList(mask, extra) {
		var list = [];
		for (var index = 0; index < 8; ++index) {
			if (mask & (1 << index)) {
				list.push("R" + index);
			}
		}
		if (extra) {
			list.push(extra);
		}
		return "{" + list.join(", ") + "}";
	}

	function disassembleThumb(opcode, address, registers) {
		var rd = "R" + (opcode & 0x7);
		var rs = "R" + ((opcode >>> 3) & 0x7);
		var immediate = opcode & 0xff;
		if ((opcode & 0xff00) === 0xdf00) {
			return "SWI #" + hex(opcode & 0xff);
		}
		if ((opcode & 0xff87) === 0x4700) {
			return "BX " + register(((opcode >>> 3) & 0xf));
		}
		if ((opcode & 0xf800) === 0xf000) {
			var highOffset = signExtend(opcode & 0x7ff, 11) << 12;
			return "BL prefix " + hex((address + 4 + highOffset) >>> 0);
		}
		if ((opcode & 0xf800) === 0xf800) {
			var lowOffset = (opcode & 0x7ff) << 1;
			return registers
				? "BL suffix " + hex((registers[14] + lowOffset) >>> 0)
				: "BL suffix +" + hex(lowOffset);
		}
		if ((opcode & 0xe000) === 0x0000) {
			var shift = (opcode >>> 11) & 0x3;
			if (shift < 3) {
				var shiftName = ["LSL", "LSR", "ASR"][shift];
				var amount = (opcode >>> 6) & 0x1f;
				if (!amount && shift > 0) {
					amount = 32;
				}
				return shiftName + " " + rd + ", " + rs + ", #" + amount;
			}
			if ((opcode & 0xf800) === 0x1800) {
				var subtract = !!(opcode & 0x0200);
				var immediateOperand = !!(opcode & 0x0400);
				var operand = immediateOperand
					? "#" + ((opcode >>> 6) & 0x7)
					: "R" + ((opcode >>> 6) & 0x7);
				return (subtract ? "SUB" : "ADD") + " " + rd + ", " + rs + ", " + operand;
			}
		}
		if ((opcode & 0xe000) === 0x2000) {
			var immediateOp = (opcode >>> 11) & 0x3;
			var immediateName = ["MOV", "CMP", "ADD", "SUB"][immediateOp];
			return immediateName + " R" + ((opcode >>> 8) & 0x7) + ", #" + immediate;
		}
		if ((opcode & 0xfc00) === 0x4000) {
			var alu = THUMB_ALU_OPERATIONS[(opcode >>> 6) & 0xf];
			var aluSource = "R" + ((opcode >>> 3) & 0x7);
			if (alu === "NEG") {
				return "NEGS " + rd + ", " + aluSource;
			}
			if (alu === "TST" || alu === "CMP" || alu === "CMN") {
				return alu + " " + rd + ", " + aluSource;
			}
			return alu + " " + rd + ", " + aluSource;
		}
		if ((opcode & 0xfc00) === 0x4400) {
			var highOperation = (opcode >>> 8) & 0x3;
			var highDest = register((opcode & 0x7) | ((opcode >>> 4) & 0x8));
			var highSource = register((opcode >>> 3) & 0xf);
			var highName = ["ADD", "CMP", "MOV", "BX"][highOperation];
			if (highOperation === 3 && (opcode & 0x0080)) {
				return ".hword " + hex(opcode & 0xffff);
			}
			return highName + " " + (highOperation === 3 ? highSource : highDest + ", " + highSource);
		}
		if ((opcode & 0xf800) === 0x4800) {
			return "LDR " + rd + ", [PC, #" + hex((opcode & 0xff) << 2) + "]";
		}
		if ((opcode & 0xf000) === 0x5000) {
			var registerType = (opcode >>> 9) & 0x7;
			var registerNames = ["STR", "STRH", "STRB", "LDSB", "LDR", "LDRH", "LDRB", "LDSH"];
			var offsetRegister = "R" + ((opcode >>> 6) & 0x7);
			var baseRegister = "R" + ((opcode >>> 3) & 0x7);
			return registerNames[registerType] + " " + rd + ", [" + baseRegister + ", " + offsetRegister + "]";
		}
		if ((opcode & 0xe000) === 0x6000) {
			var byteTransfer = !!(opcode & 0x1000);
			var loadTransfer = !!(opcode & 0x0800);
			var offsetImm = (opcode >>> 6) & 0x1f;
			if (!byteTransfer) {
				offsetImm <<= 2;
			}
			var base = "R" + ((opcode >>> 3) & 0x7);
			return (loadTransfer ? "LDR" : "STR") + (byteTransfer ? "B" : "") + " " + rd + ", [" + base + ", #" + hex(offsetImm) + "]";
		}
		if ((opcode & 0xf000) === 0x8000) {
			var halfLoad = !!(opcode & 0x0800);
			var halfOffset = ((opcode >>> 6) & 0x1f) << 1;
			return (halfLoad ? "LDRH" : "STRH") + " " + rd + ", [R" + ((opcode >>> 3) & 0x7) + ", #" + hex(halfOffset) + "]";
		}
		if ((opcode & 0xf000) === 0x9000) {
			var spLoad = !!(opcode & 0x0800);
			return (spLoad ? "LDR" : "STR") + " " + "R" + ((opcode >>> 8) & 0x7) + ", [SP, #" + hex((opcode & 0xff) << 2) + "]";
		}
		if ((opcode & 0xf000) === 0xa000) {
			var spRelative = !!(opcode & 0x0800);
			return "ADD R" + ((opcode >>> 8) & 0x7) + ", " + (spRelative ? "SP" : "PC") + ", #" + hex((opcode & 0xff) << 2);
		}
		if ((opcode & 0xff00) === 0xb000) {
			return ((opcode & 0x80) ? "SUB" : "ADD") + " SP, #" + hex((opcode & 0x7f) << 2);
		}
		if ((opcode & 0xfe00) === 0xb400 || (opcode & 0xfe00) === 0xbc00) {
			var pop = !!(opcode & 0x0800);
			var extra = opcode & 0x0100 ? (pop ? "PC" : "LR") : "";
			return (pop ? "POP " : "PUSH ") + thumbRegisterList(opcode & 0xff, extra);
		}
		if ((opcode & 0xf000) === 0xc000) {
			var multiLoad = !!(opcode & 0x0800);
			return (multiLoad ? "LDMIA" : "STMIA") + " R" + ((opcode >>> 8) & 0x7) + "!, " + thumbRegisterList(opcode & 0xff);
		}
		if ((opcode & 0xf000) === 0xd000) {
			var branchCondition = (opcode >>> 8) & 0xf;
			if (branchCondition < 14) {
				var conditionalTarget = (address + 4 + (signExtend(opcode & 0xff, 8) << 1)) >>> 0;
				return "B" + THUMB_CONDITIONS[branchCondition] + " " + hex(conditionalTarget);
			}
		}
		if ((opcode & 0xf800) === 0xe000) {
			var target = (address + 4 + (signExtend(opcode & 0x7ff, 11) << 1)) >>> 0;
			return "B " + hex(target);
		}
		return ".hword " + hex(opcode & 0xffff);
	}

	root.GBAInstructionDisassembler = Object.freeze({
		disassemble: function (opcode, thumb, address, registers) {
			if (!Number.isFinite(opcode) || !Number.isFinite(address)) {
				return "—";
			}
			return thumb
				? disassembleThumb(opcode & 0xffff, address >>> 0, registers)
				: disassembleArm(opcode >>> 0, address >>> 0);
		}
	});
})(typeof window !== "undefined" ? window : globalThis);
