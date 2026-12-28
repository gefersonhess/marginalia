import {
	agentTool,
	allow,
	type Context,
	constant,
	contribute,
	deny,
	type FacetHost,
	invalid,
	type PiRoamPrincipal,
	type RequestId,
	type SessionId,
	SessionRequestWrites,
	until,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { conversationKey, type DrawnEntry } from "@earendil-works/pi-roam/v1/harness";
import {
	CODEMODE_TOOL_NAME,
	chord,
	defineDoc,
	defineExtension,
	GenerationTask,
	hook,
	RequestSettled,
	raiseAsAgents,
	ToolTask,
	WorkerRuntime,
	withRequestInvocation,
} from "@earendil-works/pi-roam/v1/worker";
import {
	getThingWith,
	HarnessPlugins,
	SessionHarness,
	SessionSettings,
} from "@earendil-works/pi-roam/v1/worker/harness";
import { AskApart, type Question } from "./apart.ts";
import { DocumentKind, ToolApproval } from "./contract.ts";
import { marginaliaPlugin } from "./plugin.ts";
import { oneLine, shortId } from "./text.ts";

/** Longer calls can't be shown whole to the person who approves them. */
const CALL_MAX = 20_000;
const NAME_MAX = 80;

const ANSWERING: ReadonlySet<string> = new Set(
	["read", "threads", "draft", "reply", "answer", "propose", "summarize"].map((name) =>
		agentTool(DocumentKind.name, name),
	),
);

type Call = { readonly name: string; readonly arguments: Readonly<Record<string, unknown>> };
type Asked = { readonly request: RequestId; readonly shown: string };

const ASKED = marginaliaPlugin.id("asked");

/** The question a conversation answers. A fork answers it too, so it never gets around the gate. */
const QuestionDoc = defineDoc<{ question: Question | null }>({
	kind: marginaliaPlugin.id("question"),
	version: 1,
	scope: "conversation",
	history: "latest",
	fork: "current",
	initial: () => ({ question: null }),
	checkpointWhen: () => true,
});

const gate = (session: SessionId) =>
	hook(ToolTask, {
		beforeTool: async (call, api, context) => {
			const question = (await api.snapshot(QuestionDoc, api.conversationId, context))?.question ?? null;
			if (question === null || isAnswering(call, question)) return undefined;
			const { document, person } = question;
			const { leave, approvers } = await chord(
				async (ctx) => (await getThingWith(DocumentKind, document, "assist", ctx)).leaveOf({ person }, ctx),
				context,
			);

			const asked = await api.memo<Asked>(ASKED, context);
			if (leave === "run" || (leave === "read" && isReading(call))) {
				if (asked !== undefined) {
					await withdraw(session, asked.request, context);
					await setWaiting(question, false, context);
				}
				return undefined;
			}
			const shown = shownCall(call);
			if (asked !== undefined && asked.shown !== shown)
				return { block: "The call changed after someone was asked about it." };
			if (shown.length > CALL_MAX)
				return { block: "This is too long to show someone whole, so nobody can approve it." };
			const settled = asked && (await api.readSignal(RequestSettled, asked.request, context));
			if (asked !== undefined && settled?.kind === "value") {
				await setWaiting(question, false, context);
				const { request } = asked;
				const isApproved = await chord(
					async (ctx) => (await getThingWith(DocumentKind, document, "assist", ctx)).isApproved({ request }, ctx),
					context,
				);
				if (isApproved) return undefined;
				return { block: settled.value.status === "expired" ? UNANSWERED : DECLINED };
			}
			if (asked === undefined && approvers.length === 0) return { block: NOBODY };
			const gated = { conversationId: api.conversationId, callId: call.id, taskId: api.taskId };
			const input = { document: question.title, person: question.name, question: question.words, call: shown };
			const why = `${question.name} asked the agent something in "${question.title}".`;
			const receipt = await raiseAsAgents(
				ToolApproval,
				{ input, why, to: approvers },
				withRequestInvocation(gated, context),
			);
			if (asked === undefined) await api.memo<Asked>(ASKED, { request: receipt.request, shown }, context);
			if (receipt.status !== "open" && receipt.status !== "resolved") return { block: DECLINED };
			await setWaiting(question, true, context);
			return { sleep: { signals: [RequestSettled.key(receipt.request)] } };
		},
	});

/** Reads the question's document and its threads, and answers in it. Scripts count by the calls they make. */
function isAnswering({ name, arguments: given }: Call, { document }: Question): boolean {
	return name === CODEMODE_TOOL_NAME || (ANSWERING.has(name) && given.document === document);
}

/** Reads a file by a path inside the project. */
function isReading({ name, arguments: { path } }: Call): boolean {
	return name === "read" && typeof path === "string" && !/^[/\\~]|^[a-z]:|(^|[/\\])\.\.([/\\]|$)/i.test(path);
}

function shownCall({ name, arguments: given }: Call): string {
	return name === "bash" && typeof given.command === "string" && Object.keys(given).length === 1
		? given.command
		: `${name} ${JSON.stringify(given, null, 2)}`;
}

async function setWaiting({ document, subject }: Question, isWaiting: boolean, context: Context): Promise<void> {
	await chord(async (ctx) => {
		await (await getThingWith(DocumentKind, document, "assist", ctx)).setWaiting({ subject, isWaiting }, ctx);
	}, context);
}

async function withdraw(session: SessionId, request: RequestId, context: Context): Promise<void> {
	try {
		await chord(async (ctx) => {
			await (await ctx.get(SessionRequestWrites, { session })).withdraw({ request }, ctx);
		}, context);
	} catch {
		// It was answered meanwhile, and the call no longer needs that answer.
	}
}

const NOBODY =
	"This needs approval, and nobody here can give it now. Answer with what you know, and say that nobody could approve it.";
const DECLINED = "This wasn't approved. Don't try it another way. Answer with what you know, and say so.";
const UNANSWERED = "Nobody approved this in a day. Answer with what you know, and say so.";

export function serveApart(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(
		AskApart,
		(_params, _principal, _admitted, self) => {
			const harness = self.registry(SessionHarness);
			const settings = self.registry(SessionSettings);
			const { host } = self.registry(WorkerRuntime).value;
			return {
				ask: async ({ question, text, entry, requestId }, ctx) => {
					const open = (await until(harness, (value) => value !== undefined, ctx))!;
					await open.ready(ctx);
					const agent = open.objects && withTicks(open.objects.agent, "spawn");
					if (agent === undefined) throw invalid("args", "marginalia: this session's agent can't be asked now");
					const { id } = await open.durable.createConversation(
						{
							ownership: { kind: "ownerless" },
							init: async (tx, made) => {
								(await tx.doc(QuestionDoc, made)).question = question;
							},
						},
						ctx,
					);
					const conversation = conversationKey(id);
					const name = `${question.name}: ${oneLine(question.words)}`.slice(0, NAME_MAX);
					await host.root(
						(call) => agent.addAgent({ conversation, name: `${name} (${shortId(requestId)})` }, call),
						ctx,
					);
					await until(
						settings,
						(now) => now?.known === true && now.conversations.get(conversation)?.name !== undefined,
						ctx,
					);
					const author = { kind: "person", person: question.person, name: question.name } as const;
					await open.submit(
						conversation,
						{ text: `${text}\n${APART}`, author, requestId, entry: entry as DrawnEntry },
						ctx,
					);
					return null;
				},
			};
		},
		{
			admit: (_params, principal) =>
				constant(principal.kind === "server" ? allow({}) : deny("marginalia: the server alone asks")),
		},
	);
	contribute(host, marginaliaPlugin.id("gate"), (self) => {
		const { session } = self.registry(WorkerRuntime).value;
		const harness = self.registry(SessionHarness);
		const putAway = hook(GenerationTask, {
			onRunEnd: async (_end, api, context) => {
				const question = (await api.snapshot(QuestionDoc, api.conversationId, context))?.question;
				if (!question) return;
				await setWaiting(question, false, context);
				const agent = harness.value?.objects && withTicks(harness.value.objects.agent, "archive");
				const conversation = conversationKey(api.conversationId);
				await chord(async (ctx) => {
					await agent?.archiveAgent({ conversation, archived: true }, ctx);
				}, context);
			},
		});
		self.contribute(HarnessPlugins, [
			defineExtension({ name: marginaliaPlugin.id("gate"), hooks: [gate(session), putAway] }),
		]);
	});
}

const APART =
	"Beyond reading this document and answering in it, each tool call waits until a person approves it. Make one only " +
	"when the answer needs it, and give paths relative to the project.";
