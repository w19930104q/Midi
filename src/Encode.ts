import { writeMidi } from "midi-file";

import type {
	MidiControllerEvent, MidiData, MidiEndOfTrackEvent,
	MidiEvent, MidiKeySignatureEvent,
	MidiNoteOffEvent, MidiNoteOnEvent, MidiPitchBendEvent,
	MidiProgramChangeEvent, MidiSetTempoEvent, MidiTextEvent,
	MidiTimeSignatureEvent, MidiTrackNameEvent
} from "midi-file";

import { KeySignatureEvent, keySignatureKeys, MetaEvent, TempoEvent, TimeSignatureEvent } from "./Header";
import { ControlChange } from "./ControlChange";
import { PitchBend } from "./PitchBend";
import { Midi } from "./Midi";
import { Note } from "./Note";
import { Track } from "./Track";

import { flatten } from "array-flatten";

const pitchBendRange = Math.pow(2, 13);

/** Used to add `absoluteTime` property. */
type WithAbsoluteTime = { absoluteTime: number; sourceIndex?: number };

function encodeNote(note: Note, channel: number): [
	(MidiNoteOnEvent & WithAbsoluteTime),
	(MidiNoteOffEvent & WithAbsoluteTime)
] {
	return [{
		absoluteTime: note.ticks,
		channel,
		deltaTime: 0,
		noteNumber: note.midi,
		type: "noteOn",
		velocity: Math.floor(note.velocity * 127),
	},
	{
		absoluteTime: note.ticks + note.durationTicks,
		channel,
		deltaTime: 0,
		noteNumber: note.midi,
		type: "noteOff",
		velocity: Math.floor(note.noteOffVelocity * 127),
	}];
}

function encodeNotes(track: Track, channel: number): Array<MidiNoteOnEvent | MidiNoteOffEvent> {
	return flatten(track.notes.map(note => encodeNote(note, channel))) as unknown as Array<MidiNoteOnEvent | MidiNoteOffEvent>;
}

function encodeControlChange(
	cc: ControlChange,
	channel: number
): (MidiControllerEvent & WithAbsoluteTime) {
	return {
		absoluteTime: cc.ticks,
		channel,
		controllerType: cc.number,
		deltaTime: 0,
		type: "controller",
		value: Math.floor(cc.value * 127),
	};
}

function encodeControlChanges(track: Track, channel: number): MidiControllerEvent[] {
	const controlChanges: MidiControllerEvent[] = [];
	for (let i = 0; i < 127; i++) {
		if (track.controlChanges.hasOwnProperty(i)) {
			track.controlChanges[i].forEach((cc: ControlChange) => {
				controlChanges.push(encodeControlChange(cc, channel));
			});
		}
	}
	return controlChanges;
}

function encodePitchBend(
	pb: PitchBend,
	channel: number
): (MidiPitchBendEvent & WithAbsoluteTime) {
	return {
		absoluteTime: pb.ticks,
		channel,
		deltaTime: 0,
		type: "pitchBend",
		value: Math.max(
			-pitchBendRange,
			Math.min(
				pitchBendRange - 1,
				Math.round(pb.value * pitchBendRange)
			)
		),
	};
}

function encodePitchBends(track: Track, channel: number): MidiPitchBendEvent[] {
	const pitchBends: MidiPitchBendEvent[] = [];
	track.pitchBends.forEach((pb: PitchBend) => {
		pitchBends.push(encodePitchBend(pb, channel));
	});	
	return pitchBends;
}

function encodeInstrument(track: Track, channel: number): (MidiProgramChangeEvent & WithAbsoluteTime) {
	return {
		absoluteTime: 0,
		channel,
		deltaTime: 0,
		programNumber: track.instrument.number,
		type: "programChange",
	};
}

function encodeTrackName(name: string): (MidiTrackNameEvent & WithAbsoluteTime) {
	return {
		absoluteTime: 0,
		deltaTime: 0,
		meta: true,
		text: name,
		type: "trackName",
	};
}

function encodeTempo(tempo: TempoEvent): (MidiSetTempoEvent & WithAbsoluteTime) {
	return {
		absoluteTime: tempo.ticks,
		deltaTime: 0,
		meta: true,
		microsecondsPerBeat: Math.floor(60000000 / tempo.bpm),
		type: "setTempo",
	};
}

function encodeTimeSignature(timeSig: TimeSignatureEvent): (MidiTimeSignatureEvent & WithAbsoluteTime) {
	return {
		absoluteTime: timeSig.ticks,
		deltaTime: 0,
		denominator: timeSig.timeSignature[1],
		meta: true,
		metronome: 24,
		numerator: timeSig.timeSignature[0],
		thirtyseconds: 8,
		type: "timeSignature",
	};
}

// function encodeMeta(event: )

function encodeKeySignature(keySig: KeySignatureEvent): (MidiKeySignatureEvent & WithAbsoluteTime) {
	const scale = keySig.scale === "major" ? 0 : 1;
	const keyIndex = keySignatureKeys[scale].indexOf(keySig.key);
	return {
		absoluteTime: keySig.ticks,
		deltaTime: 0,
		key: keyIndex - 7,
		meta: true,
		scale: scale,
		type: "keySignature",
	};
}

function encodeText(
	textEvent: (MetaEvent & { ticks: number; })
): (MidiTextEvent & WithAbsoluteTime) {
	return {
		absoluteTime: textEvent.ticks,
		deltaTime: 0,
		meta: true,
		text: textEvent.text,
		type: textEvent.type,
	} as (MidiTextEvent & WithAbsoluteTime);
}

/**
 * Convert the MIDI object to an array.
 */
export function encode(midi: Midi, format: 0 | 1 = 1): Uint8Array {
	const midiData: MidiData = {
		header: {
			format,
			numTracks: format === 0 ? 1 : midi.tracks.length + 1,
			ticksPerBeat: midi.header.ppq,
		},
		tracks: [],
	};

	const headerEvents = [
		// The name data.
		{
			absoluteTime: 0,
			deltaTime: 0,
			meta: true,
			text: midi.header.name,
			type: "trackName",
		} as MidiTrackNameEvent,
		...midi.header.keySignatures.map(keySig => encodeKeySignature(keySig)),
		// and all the meta events (cloned for safety)
		...midi.header.meta.map(e => encodeText(e)),
		// the first track is all the tempo data
		...midi.header.tempos.map(tempo => encodeTempo(tempo)),
		// and the time signature data.
		...midi.header.timeSignatures.map(timeSig => encodeTimeSignature(timeSig)),
	];

	if (format === 0) {
		midiData.tracks = [
			[
				...headerEvents,
				...encodeFormat0TrackEvents(midi),
			],
		];
	} else {
		midiData.tracks = [
			headerEvents,
			// The remaining tracks.
			...midi.tracks.map((track) => {
				return [
					// Add the name
					encodeTrackName(track.name),
					// the instrument
					encodeInstrument(track, track.channel),
					// add the notes
					...encodeNotes(track, track.channel),
					// and the control changes
					...encodeControlChanges(track, track.channel),
					// and the pitch bends.
					...encodePitchBends(track, track.channel)
				];
			}),
		];
	}

	// Sort and set `deltaTime` of all of the tracks.
	midiData.tracks = midiData.tracks.map((track: (MidiEvent & WithAbsoluteTime)[]) => {
		track = track.sort((a, b) => {
			const timeDifference = a.absoluteTime - b.absoluteTime;
			if (timeDifference !== 0) {
				return timeDifference;
			}
			return (a.sourceIndex ?? 0) - (b.sourceIndex ?? 0);
		});
		
		let lastTime = 0;
		track.forEach(note => {
			note.deltaTime = note.absoluteTime - lastTime;
			lastTime = note.absoluteTime;
			delete note.absoluteTime;
			delete note.sourceIndex;
		});

		// End of track.
		track.push({
			deltaTime: 0,
			meta: true,
			type: "endOfTrack",
		} as (MidiEndOfTrackEvent & WithAbsoluteTime));
		return track;
	});

	// Rreturn `midiData`.
	return new Uint8Array(writeMidi(midiData));
}

function trackHasChannelEvents(track: Track): boolean {
	return (
		track.notes.length > 0 ||
		track.pitchBends.length > 0 ||
		Object.keys(track.controlChanges).some(
			(number) => track.controlChanges[Number(number)].length > 0
		)
	);
}

function createFormat0ChannelMap(midi: Midi): Map<Track, number> {
	const channelMap = new Map<Track, number>();
	const usedChannels = new Set<number>();
	const activeTracks = midi.tracks.filter(trackHasChannelEvents);

	// Channel 9 (the tenth MIDI channel) is the only standard percussion channel.
	const drumTracks = activeTracks.filter(track => track.channel === 9);
	if (drumTracks.length > 1) {
		throw new Error("Format 0 can preserve only one percussion track on channel 10.");
	}

	drumTracks.forEach(track => {
		channelMap.set(track, 9);
		usedChannels.add(9);
	});

	const melodicTracks = activeTracks.filter(track => track.channel !== 9);

	let nextChannel = 0;
	melodicTracks.forEach(track => {
		if (!usedChannels.has(track.channel)) {
			channelMap.set(track, track.channel);
			usedChannels.add(track.channel);
			return;
		}

		while (usedChannels.has(nextChannel) || nextChannel === 9) {
			nextChannel++;
		}

		if (nextChannel > 15) {
			throw new Error("Format 0 cannot preserve more than 16 independent MIDI channels.");
		}

		usedChannels.add(nextChannel);
		channelMap.set(track, nextChannel);
	});

	return channelMap;
}

function encodeFormat0TrackEvents(midi: Midi): MidiEvent[] {
	const channelMap = createFormat0ChannelMap(midi);
	const events: MidiEvent[] = [];

	midi.tracks.forEach((track, trackIndex) => {
		const channel = channelMap.get(track);
		if (channel === undefined) {
			return;
		}

		const sourceIndex = trackIndex + 1;
		events.push(withSourceIndex(encodeTrackName(track.name), sourceIndex));
		events.push(withSourceIndex(encodeInstrument(track, channel), sourceIndex));
		events.push(...encodeNotes(track, channel).map(
			event => withSourceIndex(event, sourceIndex)
		));
		events.push(...encodeControlChanges(track, channel).map(
			event => withSourceIndex(event, sourceIndex)
		));
		events.push(...encodePitchBends(track, channel).map(
			event => withSourceIndex(event, sourceIndex)
		));
	});

	return events;
}

function withSourceIndex<T extends MidiEvent>(
	event: T,
	sourceIndex: number
): T & WithAbsoluteTime {
	return {
		...(event as T & WithAbsoluteTime),
		sourceIndex,
	};
}
