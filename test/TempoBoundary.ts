import { expect } from "chai";
import { parseMidi, writeMidi } from "midi-file";
import { Midi } from "../src/Midi";

const PPQ = 480;
const MEASURE_TICKS = 4 * PPQ;
const TEMPO_BOUNDARY_TICKS = MEASURE_TICKS;
const CHORD_START_TICKS = 3 * PPQ;
const CHORD_DURATION_TICKS = 3 * PPQ;
const CHORD_END_TICKS = CHORD_START_TICKS + CHORD_DURATION_TICKS;
const CONTAINER_END_TICKS = 2 * MEASURE_TICKS;

function createBoundaryMidi(): Midi {
	const midi = new Midi();
	const track = midi.addTrack();

	track.channel = 0;
	midi.header.timeSignatures.push({
		ticks: 0,
		timeSignature: [4, 4],
	});
	midi.header.tempos = [
		{ bpm: 120, ticks: 0 },
		{ bpm: 60, ticks: TEMPO_BOUNDARY_TICKS },
	];
	midi.header.update();

	[60, 64, 67].forEach(midiNote => {
		track.addNote({
			midi: midiNote,
			ticks: CHORD_START_TICKS,
			durationTicks: CHORD_DURATION_TICKS,
			velocity: 0.8,
		});
	});
	track.endOfTrackTicks = CONTAINER_END_TICKS;

	return midi;
}

function getEndOfTrackTick(trackEvents: Array<{ type: string; deltaTime: number }>): number {
	let absoluteTicks = 0;
	let endOfTrackTicks: number | undefined;

	trackEvents.forEach(event => {
		absoluteTicks += event.deltaTime;
		if (event.type === "endOfTrack") {
			endOfTrackTicks = absoluteTicks;
		}
	});

	if (endOfTrackTicks === undefined) {
		throw new Error("Expected an endOfTrack event");
	}
	return endOfTrackTicks;
}

context("Tempo boundaries", () => {
	it("keeps tick and beat positions fixed while changing seconds after the boundary", () => {
		const midi = createBoundaryMidi();
		const track = midi.tracks[0];

		expect(track.notes).to.have.length(3);
		track.notes.forEach(note => {
			expect(note.ticks).to.equal(CHORD_START_TICKS);
			expect(note.durationTicks).to.equal(CHORD_DURATION_TICKS);
			expect(note.time).to.be.closeTo(1.5, 1e-10);
			expect(note.duration).to.be.closeTo(2.5, 1e-10);
			expect(note.time + note.duration).to.be.closeTo(4, 1e-10);
			expect(note.bars).to.be.closeTo(0.75, 1e-10);
		});

		expect(midi.header.ticksToSeconds(0)).to.equal(0);
		expect(midi.header.ticksToSeconds(CHORD_START_TICKS)).to.be.closeTo(1.5, 1e-10);
		expect(midi.header.ticksToSeconds(TEMPO_BOUNDARY_TICKS)).to.be.closeTo(2, 1e-10);
		expect(midi.header.ticksToSeconds(CHORD_END_TICKS)).to.be.closeTo(4, 1e-10);
		expect(midi.header.ticksToSeconds(CONTAINER_END_TICKS)).to.be.closeTo(6, 1e-10);

		expect(midi.header.ticksToMeasures(TEMPO_BOUNDARY_TICKS)).to.equal(1);
		expect(midi.header.ticksToMeasures(CHORD_END_TICKS)).to.be.closeTo(1.5, 1e-10);
		expect(midi.header.ticksToMeasures(CONTAINER_END_TICKS)).to.equal(2);

		expect(midi.header.secondsToTicks(2)).to.equal(TEMPO_BOUNDARY_TICKS);
		expect(midi.header.secondsToTicks(4)).to.equal(CHORD_END_TICKS);
		expect(midi.header.secondsToTicks(6)).to.equal(CONTAINER_END_TICKS);
	});

	it("uses the default 120 BPM interval before a tempo event that starts later", () => {
		const midi = new Midi();
		midi.header.tempos = [
			{ bpm: 60, ticks: TEMPO_BOUNDARY_TICKS },
		];
		midi.header.update();

		expect(midi.header.tempos[0].time).to.be.closeTo(2, 1e-10);
		expect(midi.header.ticksToSeconds(CHORD_START_TICKS)).to.be.closeTo(1.5, 1e-10);
		expect(midi.header.ticksToSeconds(TEMPO_BOUNDARY_TICKS)).to.be.closeTo(2, 1e-10);
		expect(midi.header.ticksToSeconds(CHORD_END_TICKS)).to.be.closeTo(4, 1e-10);
		expect(midi.header.secondsToTicks(1.5)).to.equal(CHORD_START_TICKS);
		expect(midi.header.secondsToTicks(2)).to.equal(TEMPO_BOUNDARY_TICKS);
	});

	it("preserves the tempo map and container end tick through export and reparse", () => {
		const midi = createBoundaryMidi();
		const bytes = midi.toArray();
		const raw = parseMidi(bytes);

		expect(raw.header.format).to.equal(1);
		expect(raw.tracks).to.have.length(2);

		const conductorTrack = raw.tracks[0] as unknown as Array<{
			type: string;
			deltaTime: number;
		}>;
		const musicTrack = raw.tracks[1] as unknown as Array<{
			type: string;
			deltaTime: number;
		}>;

		let conductorTicks = 0;
		const tempoTicks: number[] = [];
		conductorTrack.forEach(event => {
			conductorTicks += event.deltaTime;
			if (event.type === "setTempo") {
				tempoTicks.push(conductorTicks);
			}
		});
		expect(tempoTicks).to.deep.equal([0, TEMPO_BOUNDARY_TICKS]);
		expect(getEndOfTrackTick(conductorTrack)).to.equal(TEMPO_BOUNDARY_TICKS);
		expect(getEndOfTrackTick(musicTrack)).to.equal(CONTAINER_END_TICKS);

		const reparsed = new Midi(bytes);
		expect(reparsed.tracks).to.have.length(1);
		const reparsedTrack = reparsed.tracks[0];

		expect(reparsedTrack.endOfTrackTicks).to.equal(CONTAINER_END_TICKS);
		expect(reparsedTrack.notes).to.have.length(3);
		expect(reparsedTrack.notes.map(note => note.ticks)).to.deep.equal([
			CHORD_START_TICKS,
			CHORD_START_TICKS,
			CHORD_START_TICKS,
		]);
		expect(reparsedTrack.notes.every(note =>
			note.durationTicks === CHORD_DURATION_TICKS
		)).to.equal(true);
		expect(reparsed.header.tempos.map(tempo => [tempo.ticks, tempo.bpm])).to.deep.equal([
			[0, 120],
			[TEMPO_BOUNDARY_TICKS, 60],
		]);
		expect(reparsed.header.ticksToSeconds(CONTAINER_END_TICKS)).to.be.closeTo(6, 1e-10);

		const reencodedBytes = reparsed.toArray();
		const reencodedRaw = parseMidi(reencodedBytes);
		const reencodedMusicTrack = reencodedRaw.tracks[1] as unknown as Array<{
			type: string;
			deltaTime: number;
		}>;
		expect(getEndOfTrackTick(reencodedMusicTrack)).to.equal(CONTAINER_END_TICKS);
	});

	it("carries the source end tick onto every split channel track", () => {
		const bytes = writeMidi({
			header: { format: 0, numTracks: 1, ticksPerBeat: 96 },
			tracks: [[
				{ deltaTime: 0, type: "noteOn", channel: 0, noteNumber: 60, velocity: 80 },
				{ deltaTime: 0, type: "noteOn", channel: 1, noteNumber: 64, velocity: 80 },
				{ deltaTime: 48, type: "noteOff", channel: 0, noteNumber: 60, velocity: 0 },
				{ deltaTime: 0, type: "noteOff", channel: 1, noteNumber: 64, velocity: 0 },
				{ deltaTime: 48, type: "endOfTrack", meta: true },
			]],
		} as any);

		const midi = new Midi(bytes);
		expect(midi.tracks.map(track => track.endOfTrackTicks)).to.deep.equal([96, 96]);

		const exportedBytes = midi.toArray();
		const exported = new Midi(exportedBytes);
		const raw = parseMidi(exportedBytes);
		expect(raw.tracks).to.have.length(3);
		[raw.tracks[1], raw.tracks[2]].forEach(trackData => {
			const trackEvents = trackData as unknown as Array<{
				type: string;
				deltaTime: number;
			}>;
			expect(getEndOfTrackTick(trackEvents)).to.equal(96);
		});
		expect(exported.tracks.map(track => track.endOfTrackTicks)).to.deep.equal([96, 96]);
	});
});
