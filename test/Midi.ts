import { expect } from "chai";
import { readFileSync, unlinkSync, writeFileSync } from "fs";
import { resolve } from "path";
import {
	MidiControllerEvent,
	MidiNoteOnEvent,
	MidiPitchBendEvent,
	MidiProgramChangeEvent,
	parseMidi,
	writeMidi,
} from "midi-file";
import { Midi } from "../src/Midi";
// add fetch to the window so that the fetch function could work
// eslint-disable-next-line @typescript-eslint/no-var-requires
const fetch = require("node-fetch");
// eslint-disable-next-line @typescript-eslint/ban-ts-ignore
// @ts-ignore
global.fetch = fetch;
import { createServer } from "http-server";

context("Midi", () => {

	describe("empty constructor", () => {

		it("has the correct number of tracks", () => {
			const midi = new Midi();
			expect(midi.tracks.length).to.equal(0);
		});

		it("can get/set name", () => {
			const midi = new Midi();
			expect(midi.name).to.equal("");

			midi.name = "test";
			expect(midi.name).to.equal("test");
		});

		it("can add a track", () => {
			const midi = new Midi();
			expect(midi.tracks).to.have.length(0);

			const track = midi.addTrack();
			expect(midi.tracks).to.have.length(1);

			expect(track.notes).to.have.length(0);

			// add note to the empty track
			track.addNote({
				midi: 44,
				time: 0
			});
			expect(track.notes).to.have.length(1);
		});
	});

	describe("from a file", () => {

		it("has a duration", () => {
			const midi = new Midi(readFileSync(resolve(__dirname, "./midi/debussy/childrens_corner_1.mid")));
			expect(midi.duration).to.be.closeTo(143, 0.5);
		});

		it("has a duration in ticks", () => {
			const midi = new Midi(readFileSync(resolve(__dirname, "./midi/debussy/childrens_corner_1.mid")));
			expect(midi.durationTicks).to.equal(144240);
		});
	});

	describe("from a url", () => {

		let server = null;
		before(done => {
			server = createServer({
				root: resolve(__dirname, "./midi"),
			});
			server.listen(9999, () => done());
		});

		after(() => {
			server.close();
		});

		it("can use static fromUrl method", async () => {
			const url = "http://localhost:9999/bach/bach_847.mid";
			const midi = await Midi.fromUrl(url);
			expect(midi.name).to.include("Das wohltemperierte Klavier I - Praeludium und Fuge 2 in c-Moll BWV 847");
		});

		it("throws an error when theres no file", async () => {
			const url = "http://localhost:9999/bach/nope.mid";
			let threwError = false;
			try {
				await Midi.fromUrl(url);
			} catch (e) {
				threwError = true;
			}
			expect(threwError).to.be.true;

		});
	});

	context("clone", () => {

		it("can clone a midi file", () => {
			const midi = new Midi(readFileSync(resolve(__dirname, "./midi/bach/bach_846.mid")));
			const clone = midi.clone();
			expect(midi.toJSON()).to.deep.equal(clone.toJSON());
		});

		it("changes to the clone dont change the original", () => {
			const original = new Midi(readFileSync(resolve(__dirname, "./midi/bach/bach_846.mid")));
			const clone = original.clone();
			// change the clone
			clone.tracks[0].notes[0].ticks = 111;
			// shouldnt affect the original
			expect(original.tracks[0].notes[0].ticks).to.not.equal(111);
		});
	});

	context("roundtrip", () => {

		it("can encode and decode header keySignatures", () => {
			const original = new Midi();
			original.fromJSON({
				header: {
					name: "test",
					tempos: [
					],
					timeSignatures: [
					],
					meta: [

					],
					ppq: 480,
					keySignatures: [
						{
							key: "C",
							scale: "major",
							ticks: 0,
						},
						{
							key: "Cb",
							scale: "major",
							ticks: 1,
						},
						{
							key: "C#",
							scale: "major",
							ticks: 2,
						},
						{
							key: "Ab",
							scale: "minor",
							ticks: 3,
						},
						{
							key: "C",
							scale: "minor",
							ticks: 4,
						},
						{
							key: "D#",
							scale: "minor",
							ticks: 5,
						},
						{
							key: "A#",
							scale: "minor",
							ticks: 6,
						},
					],
				},
				tracks: [],
			});

			const copy = new Midi(original.toArray());

			expect(original.toJSON()).to.deep.equal(copy.toJSON());
		});
	});

	context("Format 0", () => {
		it("keeps each source track's notes and controllers on a separate channel", () => {
			const midi = new Midi();

			const first = midi.addTrack();
			first.channel = 0;
			first.addNote({
				midi: 60,
				ticks: 0,
				durationTicks: 480,
			});
			first.addCC({ number: 7, ticks: 10, value: 0.5 });
			first.addPitchBend({ ticks: 20, value: 0.25 });

			const second = midi.addTrack();
			second.channel = 0;
			second.addNote({
				midi: 60,
				ticks: 0,
				durationTicks: 480,
			});
			second.addCC({ number: 7, ticks: 10, value: 0.75 });
			second.addPitchBend({ ticks: 20, value: -0.5 });

			const drums = midi.addTrack();
			drums.channel = 9;
			drums.addNote({
				midi: 36,
				ticks: 0,
				durationTicks: 240,
			});

			const output = parseMidi(midi.toFormat0Array());

			expect(output.header.format).to.equal(0);
			expect(output.header.numTracks).to.equal(1);
			expect(output.tracks).to.have.length(1);

			const events = output.tracks[0];
			const noteOns = events.filter(
				(event): event is MidiNoteOnEvent => event.type === "noteOn"
			);
			const controllers = events.filter(
				(event): event is MidiControllerEvent => event.type === "controller"
			);
			const pitchBends = events.filter(
				(event): event is MidiPitchBendEvent => event.type === "pitchBend"
			);
			const programChanges = events.filter(
				(event): event is MidiProgramChangeEvent => event.type === "programChange"
			);

			expect(noteOns).to.have.length(3);
			expect(new Set(noteOns.map(event => event.channel))).to.have.length(3);
			expect(noteOns.find(event => event.noteNumber === 36).channel).to.equal(9);

			expect(controllers).to.have.length(2);
			expect(controllers[0].channel).to.not.equal(controllers[1].channel);
			expect(controllers.every(event => event.channel !== 9)).to.equal(true);

			expect(pitchBends).to.have.length(2);
			expect(pitchBends[0].channel).to.not.equal(pitchBends[1].channel);
			expect(pitchBends.every(event => event.channel !== 9)).to.equal(true);
			expect(pitchBends.map(event => event.value).sort((a, b) => a - b)).to.deep.equal([
				-4096,
				2048,
			]);

			expect(programChanges.map(event => event.channel)).to.have.members(
				Array.from(new Set(noteOns.map(event => event.channel)))
			);

			// Encoding must not remap or otherwise mutate the in-memory source.
			expect(midi.tracks[0].channel).to.equal(0);
			expect(midi.tracks[1].channel).to.equal(0);
			expect(midi.tracks[2].channel).to.equal(9);
		});

		it("preserves pitch bend timing through JSON", () => {
			const midi = new Midi();
			const track = midi.addTrack();
			track.addPitchBend({ ticks: 960, value: 0.5 });

			const copy = new Midi();
			copy.fromJSON(midi.toJSON());

			expect(copy.tracks[0].pitchBends[0].ticks).to.equal(960);
		});

		it("matches overlapping note-off events using the channel", () => {
			const bytes = writeMidi({
				header: {
					format: 0,
					numTracks: 1,
					ticksPerBeat: 480,
				},
				tracks: [[
					{ deltaTime: 0, channel: 0, type: "noteOn", noteNumber: 60, velocity: 100 },
					{ deltaTime: 0, channel: 1, type: "noteOn", noteNumber: 60, velocity: 100 },
					{ deltaTime: 120, channel: 1, type: "noteOff", noteNumber: 60, velocity: 0 },
					{ deltaTime: 360, channel: 0, type: "noteOff", noteNumber: 60, velocity: 0 },
					{ deltaTime: 0, meta: true, type: "endOfTrack" },
				]],
			});
			const midi = new Midi(new Uint8Array(bytes));

			expect(midi.tracks).to.have.length(2);
			expect(midi.tracks[0].notes[0].durationTicks).to.equal(480);
			expect(midi.tracks[1].notes[0].durationTicks).to.equal(120);
		});

		it("errors when more than 16 independent channels are required", () => {
			const midi = new Midi();
			for (let i = 0; i < 17; i++) {
				const track = midi.addTrack();
				track.channel = 0;
				track.addNote({
					midi: 60,
					ticks: 0,
					durationTicks: 10,
				});
			}

			expect(() => midi.toFormat0Array()).to.throw(
				"Format 0 cannot preserve more than 16 independent MIDI channels."
			);
		});
	});
});
