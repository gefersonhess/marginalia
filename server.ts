import {
	type Caller,
	type Ctx,
	callerKeyOf,
	contribute,
	defineFacet,
	forbidden,
	invalid,
	type PersonId,
	type PiRoamPrincipal,
	type Reference,
	type ThingId,
	ThingPlace,
	until,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import {
	callerOfPrincipal,
	Gives,
	People,
	PersonsRemoved,
	ServerRuntime,
	serveRequestTypes,
	serveSelections,
	Things,
	thingServer,
	WorkspaceKindOf,
} from "@earendil-works/pi-roam/v1/server";
import { placeReachNow } from "@earendil-works/pi-roam/v1/server/files";
import { AllDocuments, type Author, type Backlink, DocumentKind, type SyncTarget, ToolApproval } from "./contract.ts";
import { approversOf, isApproved, leaveOf } from "./leave.ts";
import { messages } from "./messages.ts";
import { marginaliaPlugin } from "./plugin.ts";
import { request } from "./sends.ts";
import { DiscussionStore, serveStore } from "./store.ts";
import { Syncer, serveSyncer } from "./sync.ts";

const DRAFTERS = 50;

export default defineFacet((host, self) => {
	serveRequestTypes(self, [ToolApproval]);
	serveSelections(host, [AllDocuments]);
	serveStore(host);
	serveSyncer(host);
	thingServer(host, DocumentKind, {
		implement: ({ thing: document, workspace, caller, self }) => {
			const store = self.get(DiscussionStore, {});
			const syncer = self.get(Syncer, {});
			const things = self.get(Things, {});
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
			const askFor = async (
				{ kind, words, about }: Parameters<typeof request>[1],
				ctx: Ctx<PiRoamPrincipal>,
				level?: string,
			) => {
				const { person } = personOf(ctx);
				const asked = { document, person, question: words, ...(level !== undefined && { level }) };
				const { answer } = await store.addQuestion(asked, ctx);
				try {
					await request(desk(), { kind, words, about: { answer, ...about } }, ctx);
				} catch (error) {
					await store.discard({ document, person, answer }, ctx);
					throw error;
				}
				return { answer };
			};
			return {
				sync: () =>
					self.derive(
						[self.liveQuery(store.syncs.ofDocument, { document }, { first: 1 })],
						([{ rows }]) => rows[0] ?? null,
					),
				versions: () => self.list("versions", [[store.versions.ofDocument, { document }]]).value,
				threads: () => self.list("threads", [[store.threads.ofDocument, { document }]]).value,
				places: () => self.list("places", [[store.places.ofDocument, { document }]]).value,
				comments: () => self.list("comments", [[store.comments.ofDocument, { document }]]).value,
				log: () => self.list("log", [[store.log.ofDocument, { document }]]).value,
				drafters: () =>
					self.derive([self.liveQuery(store.drafts.ofDocument, { document }, { first: DRAFTERS })], ([{ rows }]) =>
						rows.map(({ person, name }) => ({
							name,
							isYou: caller.kind === "person" && caller.person === person,
						})),
					),
				fixes: () => self.list("fixes", [[store.fixes.ofDocument, { document }]]).value,
				waits: () => self.list("waits", [[store.waits.ofDocument, { document }]]).value,
				answers: () =>
					self.list("answers", [[store.answers.ofPerson, { document, person: ownerOf(caller) }]]).value,
				files: async (_args, ctx) => {
					const name = (await things.nameOf({ thing: document }, ctx)) ?? "";
					return (await store.files({ document, name }, ctx)).files;
				},
				linkedFrom: async (_args, ctx) => {
					const links = await store.linksTo({ document }, ctx);
					const sources = [...new Set(links.map((link) => link.document))];
					const names = new Map(
						await Promise.all(
							sources.map(
								async (source) => [source, await nameFor(caller, source, workspace, things, ctx)] as const,
							),
						),
					);
					return links.flatMap((link): Backlink[] => {
						const name = names.get(link.document);
						return name === undefined ? [] : [{ ...link, name }];
					});
				},
				syncTo: async ({ target }, ctx) => {
					if (target !== null) await checkTarget(target, workspace, things, ctx);
					return store.syncTo({ document, workspace, target }, ctx);
				},
				syncNow: ({ overwrite = false }, ctx) => syncer.sync({ document, overwrite }, ctx),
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
				ask: ({ question, version, level, quote, isOnDraft }, ctx) => {
					const about = {
						version: String(version),
						...(level === undefined ? {} : { level }),
						...(quote === undefined ? {} : { quote }),
						...(isOnDraft ? { draft: "yes" } : {}),
					};
					return askFor({ kind: "question", words: question, about }, ctx);
				},
				proposeChange: ({ level }, ctx) =>
					askFor({ kind: "change", words: "Propose a change to the text.", about: { level } }, ctx, level),
				discard: ({ answer }, ctx) => store.discard({ document, person: personOf(ctx).person, answer }, ctx),
				draft: (_args, ctx) => store.draft({ document, person: personOf(ctx).person }, ctx),
				saveDraft: (draft, ctx) => {
					const { person, name } = personOf(ctx);
					return store.saveDraft({ document, person, name, draft }, ctx);
				},
				dropDraft: (_args, ctx) => store.dropDraft({ document, person: personOf(ctx).person }, ctx),
				draftFor: ({ answer }, ctx) => store.draftFor({ document, answer }, ctx),
				addFix: (fix, ctx) => store.addFix({ document, ...by(ctx), fix }, ctx),
				dropFix: ({ fix }, ctx) => store.dropFix({ document, fix }, ctx),
				publish: (next, ctx) => store.publish({ document, ...by(ctx), next }, ctx),
				putBack: ({ thread }, ctx) => store.putBack({ document, author: by(ctx).author, thread }, ctx),
				fillAnswer: (args, ctx) => store.fillAnswer({ document, ...args }, ctx),
				fillChange: (args, ctx) => store.fillChange({ document, ...args }, ctx),
				fillSummary: ({ level, summary }, ctx) =>
					store.fillSummary({ document, author: by(ctx).author, level, text: summary }, ctx),
				leaveOf: async ({ person }, ctx) => ({
					leave: await leaveOf(person, { workspace, document }, ctx),
					approvers: await approversOf({ workspace, document }, ctx),
				}),
				isApproved: ({ request }, ctx) => isApproved(request, { workspace, document }, ctx),
				setWaiting: (wait, ctx) => store.setWaiting({ document, ...wait }, ctx),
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
	contribute(host, marginaliaPlugin.id("upkeep"), (self) => {
		const store = self.get(DiscussionStore, {});
		self.get(Syncer, {});
		self.contribute(PersonsRemoved, async (persons, ctx) => {
			await store.forget({ persons: [...persons] }, ctx);
		});
	});
});

/** The name of a document that `caller` may read, where it lives or from `workspace`. */
async function nameFor(
	caller: Caller,
	document: ThingId,
	workspace: WorkspaceId,
	things: Reference<typeof Things>,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<string | undefined> {
	const callerKey = callerKeyOf(caller);
	for (const place of [await placeOf(document, ctx), workspace]) {
		if (place === undefined) continue;
		const answer = await things.answerOf({ workspace: place, thing: document, callerKey }, ctx);
		if (answer?.ticks.includes("read")) return answer.name;
	}
	return undefined;
}

async function placeOf(thing: ThingId, ctx: Ctx<PiRoamPrincipal>): Promise<WorkspaceId | undefined> {
	try {
		const place = await ctx.get(ThingPlace, { thing });
		try {
			return await until(place.workspace, (at) => at !== "", ctx);
		} finally {
			place.release();
		}
	} catch {
		// It is gone: a place refuses whoever asks for a thing it no longer holds.
		return undefined;
	}
}

async function checkTarget(
	{ machine, folder, branch }: SyncTarget,
	workspace: WorkspaceId,
	things: Reference<typeof Things>,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<void> {
	const parts = folder.split("/");
	if (parts.length < 2 || parts.some((part) => /^(\.*|\.git)$|\\/i.test(part)))
		throw invalid("args", "marginalia: the folder is not one in the repository, two levels deep", {
			message: messages.message("badFolder"),
		});
	if (branch !== null && !/^[\w][\w./-]*$/.test(branch))
		throw invalid("args", "marginalia: not a branch's name", { message: messages.message("badBranch") });
	const { principal } = ctx;
	const reach =
		principal?.kind === "person" &&
		(await placeReachNow(things, { workspace, machine }, callerOfPrincipal(principal), ctx));
	if (!reach || reach.kind !== "use")
		throw forbidden("marginalia: you may not use this machine", { message: messages.message("noMachine") });
}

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

function personOf({ principal }: Ctx<PiRoamPrincipal>) {
	if (principal?.kind !== "person") throw forbidden("marginalia: only a person does this");
	return principal;
}
