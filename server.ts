import {
	type Caller,
	type Ctx,
	callerKeyOf,
	contribute,
	defineFacet,
	forbidden,
	type PersonId,
	type PiRoamPrincipal,
} from "@earendil-works/pi-roam/v1";
import {
	Gives,
	People,
	PersonsRemoved,
	ServerRuntime,
	thingServer,
	WorkspaceKindOf,
} from "@earendil-works/pi-roam/v1/server";
import { type Author, DocumentKind } from "./contract.ts";
import { marginaliaPlugin } from "./plugin.ts";
import { request } from "./sends.ts";
import { DiscussionStore, serveStore } from "./store.ts";

export default defineFacet((host) => {
	serveStore(host);
	thingServer(host, DocumentKind, {
		implement: ({ thing: document, workspace, caller, self }) => {
			const store = self.get(DiscussionStore, {});
			const given = self.get(Gives, { workspace, callerKey: callerKeyOf(caller) }).answers;
			const place = self.get(WorkspaceKindOf, { workspace }).kind;
			const runtime = self.registry(ServerRuntime);
			const desk = () => ({ host: runtime.value.host, workspace, document, given, place });
			const askSummary = async (level: string, ctx: Ctx<PiRoamPrincipal>) => {
				await store.awaitSummary({ document, level }, ctx);
				try {
					await request(desk(), { kind: "summary", words: "Summarize this level.", about: { level } }, ctx);
				} catch (error) {
					await store.stopAwaiting({ document, level }, ctx);
					throw error;
				}
				return null;
			};
			return {
				versions: () => self.list("versions", [[store.versions.ofDocument, { document }]]).value,
				threads: () => self.list("threads", [[store.threads.ofDocument, { document }]]).value,
				places: () => self.list("places", [[store.places.ofDocument, { document }]]).value,
				comments: () => self.list("comments", [[store.comments.ofDocument, { document }]]).value,
				log: () => self.list("log", [[store.log.ofDocument, { document }]]).value,
				answers: () =>
					self.list("answers", [[store.answers.ofPerson, { document, person: ownerOf(caller) }]]).value,
				source: (args, ctx) => store.source({ document, ...args }, ctx),
				startThread: (thread, ctx) => store.startThread({ document, ...by(ctx), thread }, ctx),
				reply: (comment, ctx) => store.reply({ document, ...by(ctx), comment }, ctx),
				resolve: ({ level, summary }, ctx) =>
					store.resolve({ document, author: by(ctx).author, level, text: summary ?? "" }, ctx),
				reopen: ({ level }, ctx) => store.reopen({ document, author: by(ctx).author, level }, ctx),
				requestSummary: ({ level }, ctx) => askSummary(level, ctx),
				callAgent: async ({ comment }, ctx) => {
					const { level, body } = await store.setAsked({ document, comment, asked: true }, ctx);
					try {
						await request(desk(), { kind: "comment", words: body, about: { level, comment } }, ctx);
					} catch (error) {
						await store.setAsked({ document, comment, asked: false }, ctx);
						throw error;
					}
					return null;
				},
				ask: async ({ question, version, level, quote }, ctx) => {
					const person = asking(ctx);
					const { answer } = await store.addQuestion({ document, person, question }, ctx);
					const about = {
						answer,
						version: String(version),
						...(level === undefined ? {} : { level }),
						...(quote === undefined ? {} : { quote }),
					};
					try {
						await request(desk(), { kind: "question", words: question, about }, ctx);
					} catch (error) {
						await store.discard({ document, person, answer }, ctx);
						throw error;
					}
					return { answer };
				},
				discard: ({ answer }, ctx) => store.discard({ document, person: asking(ctx), answer }, ctx),
				save: (draft, ctx) => store.save({ document, author: by(ctx).author, draft }, ctx),
				fillAnswer: (args, ctx) => store.fillAnswer({ document, ...args }, ctx),
				fillSummary: ({ level, summary }, ctx) =>
					store.fillSummary({ document, author: by(ctx).author, level, text: summary }, ctx),
			};
		},
		making: async ({ thing: document, input, by: maker }, ctx) => {
			const store = await ctx.get(DiscussionStore, {});
			const people = await ctx.get(People, {});
			const person = maker.kind === "person" ? await people.named({ person: maker.person }, ctx) : null;
			const author: Author = person === null ? AGENT : { kind: "person", name: person.name };
			if (input.files !== undefined) {
				await store.restore({ document, files: input.files }, ctx);
				return;
			}
			await store.create({ document, markdown: input.markdown ?? "", author }, ctx);
		},
		deleted: async (document, ctx) => {
			await (await ctx.get(DiscussionStore, {})).clear({ document }, ctx);
		},
	});
	contribute(host, marginaliaPlugin.id("answers"), (self) => {
		const store = self.get(DiscussionStore, {});
		self.contribute(PersonsRemoved, async (persons, ctx) => {
			await store.forget({ persons: [...persons] }, ctx);
		});
	});
});

function by({ principal }: Ctx<PiRoamPrincipal>): { readonly author: Author; readonly person?: PersonId } {
	return { author: authorOf(principal), ...(principal?.kind === "person" ? { person: principal.person } : {}) };
}

const AGENT: Author = { kind: "agent", name: "" };

function authorOf(principal: PiRoamPrincipal | undefined): Author {
	return principal?.kind === "person" ? { kind: "person", name: principal.name } : AGENT;
}

/** Whose answers `caller` reads: the tick that gives them is for people alone. */
function ownerOf(caller: Caller): PersonId {
	if (caller.kind !== "person") throw forbidden("marginalia: only a person has answers");
	return caller.person;
}

function asking({ principal }: Ctx<PiRoamPrincipal>): PersonId {
	if (principal?.kind !== "person") throw forbidden("marginalia: only a person asks the agent");
	return principal.person;
}
