import { expect } from "chai";
import { readFileSync, unlinkSync, writeFileSync } from "fs";
import { resolve } from "path";
import type { MidiUnknownEvent } from "midi-file";
import { parseMidi, writeMidi } from "midi-file";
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

		it("rejects a truncated file without changing an existing MIDI or its input", () => {
			const validFile = new Uint8Array(readFileSync(resolve(__dirname, "./midi/bach/bach_846.mid")));
			const existingMidi = new Midi(validFile);
			const existingMidiJSON = existingMidi.toJSON();
			const inputSnapshot = Array.from(validFile);
			const truncatedLengths = [
				validFile.length - 1,
				validFile.length - 10,
				Math.floor(validFile.length * 0.9),
				Math.floor(validFile.length / 2),
			];

			truncatedLengths.forEach(length => {
				const truncatedFile = validFile.slice(0, length);
				const truncatedSnapshot = Array.from(truncatedFile);

				expect(() => new Midi(truncatedFile)).to.throw(/Incomplete MIDI file/);
				expect(Array.from(truncatedFile)).to.deep.equal(truncatedSnapshot);
			});

			expect(Array.from(validFile)).to.deep.equal(inputSnapshot);
			expect(existingMidi.toJSON()).to.deep.equal(existingMidiJSON);

			const repairedMidi = new Midi(validFile.slice().buffer);
			expect(repairedMidi.tracks.length).to.equal(existingMidi.tracks.length);
			expect(repairedMidi.toJSON()).to.deep.equal(existingMidiJSON);
		});

		it("rejects a complete track chunk that is missing its endOfTrack event", () => {
			const midiFile = Uint8Array.from(writeMidi({
				header: {
					format: 0,
					numTracks: 1,
					ticksPerBeat: 480,
				},
				tracks: [
					[
						{
							deltaTime: 0,
							meta: true,
							type: "endOfTrack",
						},
					],
				],
			}));
			const missingEndOfTrack = midiFile.subarray(0, midiFile.length - 4);
			new DataView(missingEndOfTrack.buffer).setUint32(18, missingEndOfTrack.length - 22);

			expect(() => new Midi(missingEndOfTrack)).to.throw(/missing an endOfTrack event/);
		});

		it("parses a valid file containing an unknown meta event", () => {
			const midiFile = Uint8Array.from(writeMidi({
				header: {
					format: 0,
					numTracks: 1,
					ticksPerBeat: 480,
				},
				tracks: [
					[
						{
							data: [1, 2, 3],
							deltaTime: 0,
							meta: true,
							metatypeByte: 0x4d,
							type: "unknownMeta",
						},
						{
							channel: 0,
							deltaTime: 0,
							noteNumber: 60,
							type: "noteOn",
							velocity: 100,
						},
						{
							channel: 0,
							deltaTime: 480,
							noteNumber: 60,
							type: "noteOff",
							velocity: 0,
						},
						{
							deltaTime: 0,
							meta: true,
							type: "endOfTrack",
						},
					],
				],
			// eslint-disable-next-line @typescript-eslint/no-explicit-any
			} as any));

			const parsedMidi = parseMidi(midiFile);
			const unknownEvent = parsedMidi.tracks[0][0] as MidiUnknownEvent;
			expect(unknownEvent.type).to.equal("unknownMeta");
			expect(Array.from(unknownEvent.data)).to.deep.equal([1, 2, 3]);

			const midi = new Midi(midiFile);
			expect(midi.tracks).to.have.length(1);
			expect(midi.tracks[0].notes).to.have.length(1);
			expect(midi.tracks[0].notes[0].midi).to.equal(60);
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
});
