/**
 * Validate that a MIDI file contains every byte and track that it declares.
 * The underlying parser treats some premature EOF cases as valid input, so
 * this check runs before parsing to make sure a failed import never produces
 * a partially parsed file.
 */
export function validateMidiFile(data: ArrayLike<number>): void {
	const validator = new MidiFileValidator(data);
	validator.validate();
}

class MidiFileValidator {
	private readonly data: ArrayLike<number>;
	private position = 0;

	constructor(data: ArrayLike<number>) {
		this.data = data;
	}

	validate(): void {
		const headerId = this.readString(4);
		const headerLength = this.readUInt32();
		const headerEnd = this.position + headerLength;

		if (headerId !== "MThd") {
			throw new Error(`Invalid MIDI file: expected an MThd chunk, got '${headerId}'`);
		}

		if (headerLength < 6 || headerEnd > this.data.length) {
			throw new Error("Incomplete MIDI file: header chunk is truncated");
		}

		this.readUInt16();
		const trackCount = this.readUInt16();
		this.readUInt16();
		this.position = headerEnd;

		for (let trackIndex = 0; trackIndex < trackCount; trackIndex++) {
			if (this.position >= this.data.length) {
				throw new Error(`Incomplete MIDI file: missing track ${trackIndex + 1} of ${trackCount}`);
			}

			const trackId = this.readString(4);
			const trackLength = this.readUInt32();
			const trackEnd = this.position + trackLength;

			if (trackId !== "MTrk") {
				throw new Error(`Invalid MIDI file: expected an MTrk chunk, got '${trackId}'`);
			}

			if (trackEnd > this.data.length) {
				throw new Error(`Incomplete MIDI file: track ${trackIndex + 1} is truncated`);
			}

			this.validateTrack(trackEnd);
			this.position = trackEnd;
		}
	}

	private validateTrack(trackEnd: number): void {
		let lastStatusByte: number | null = null;
		let foundEndOfTrack = false;

		while (this.position < trackEnd) {
			if (foundEndOfTrack) {
				throw new Error("Invalid MIDI file: found an event after endOfTrack");
			}

			this.readVariableLengthInteger(trackEnd);
			const statusByte = this.readUInt8(trackEnd);

			if (statusByte === 0xff) {
				const metaType = this.readUInt8(trackEnd);
				const metaLength = this.readVariableLengthInteger(trackEnd);
				this.skipBytes(metaLength, trackEnd);

				if (metaType === 0x2f) {
					if (metaLength !== 0) {
						throw new Error("Invalid MIDI file: endOfTrack event must have a length of 0");
					}
					foundEndOfTrack = true;
				}
			} else if (statusByte === 0xf0 || statusByte === 0xf7) {
				const eventLength = this.readVariableLengthInteger(trackEnd);
				this.skipBytes(eventLength, trackEnd);
			} else {
				let eventStatusByte = statusByte;
				let dataBytesAlreadyRead = 0;

				if ((statusByte & 0x80) === 0) {
					if (lastStatusByte === null) {
						throw new Error("Invalid MIDI file: running status encountered before a status byte");
					}
					eventStatusByte = lastStatusByte;
					dataBytesAlreadyRead = 1;
				} else {
					lastStatusByte = statusByte;
				}

				const eventType = eventStatusByte & 0xf0;
				let dataLength = 0;

				switch (eventType) {
					case 0x80:
					case 0x90:
					case 0xa0:
					case 0xb0:
					case 0xe0:
						dataLength = 2;
						break;
					case 0xc0:
					case 0xd0:
						dataLength = 1;
						break;
					default:
						throw new Error(`Invalid MIDI file: unrecognized status byte 0x${eventStatusByte.toString(16)}`);
				}

				this.skipBytes(dataLength - dataBytesAlreadyRead, trackEnd);
			}
		}

		if (!foundEndOfTrack) {
			throw new Error("Incomplete MIDI file: track is missing an endOfTrack event");
		}
	}

	private readVariableLengthInteger(end: number): number {
		let value = 0;
		let byte: number;

		do {
			byte = this.readUInt8(end);
			value = value * 128 + (byte & 0x7f);
		} while (byte & 0x80);

		return value;
	}

	private skipBytes(length: number, end: number): void {
		if (length < 0 || this.position + length > end) {
			throw new Error("Incomplete MIDI file: event data is truncated");
		}
		this.position += length;
	}

	private readString(length: number): string {
		let value = "";
		for (let i = 0; i < length; i++) {
			value += String.fromCharCode(this.readUInt8(this.data.length));
		}
		return value;
	}

	private readUInt8(end: number): number {
		if (this.position >= end) {
			throw new Error("Incomplete MIDI file: reached the end of a chunk before parsing completed");
		}
		return this.data[this.position++];
	}

	private readUInt16(): number {
		const firstByte = this.readUInt8(this.data.length);
		const secondByte = this.readUInt8(this.data.length);
		return firstByte * 256 + secondByte;
	}

	private readUInt32(): number {
		return this.readUInt16() * 65536 + this.readUInt16();
	}
}
