import {
	type Ctx,
	callerKeyOf,
	type PersonId,
	type PiRoamPrincipal,
	type RequestId,
	sessionOf,
	until,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { RequestOutcomeOf, RolePersons, SessionAccess, Things } from "@earendil-works/pi-roam/v1/server";
import type { DocumentId, Leave } from "./contract.ts";

type At = { readonly workspace: WorkspaceId; readonly document: DocumentId };

/** Whether `person` may write to the agent of the session at `workspace`, and so have it do anything there. */
export async function maySend(person: PersonId, workspace: WorkspaceId, ctx: Ctx<PiRoamPrincipal>): Promise<boolean> {
	const access = await ctx.get(SessionAccess, {
		session: sessionOf(workspace),
		callerKey: callerKeyOf({ kind: "person", person }),
	});
	try {
		const answer = await until(access.answer, (now) => now !== undefined, ctx);
		return answer?.ticks.includes("send") === true;
	} finally {
		access.release();
	}
}

export async function leaveOf(person: PersonId, at: At, ctx: Ctx<PiRoamPrincipal>): Promise<Leave> {
	const ticks = await ticksOf(person, at, ctx);
	return ticks.includes("commands") ? "run" : ticks.includes("project") ? "read" : "answer";
}

/** Who approves commands on the document, by their own role or a group's, and gets the session's requests. */
export async function approversOf(at: At, ctx: Ctx<PiRoamPrincipal>): Promise<PersonId[]> {
	const everyone = await ctx.get(RolePersons, { workspace: "" as WorkspaceId });
	try {
		const persons = await until(everyone.persons, () => true, ctx);
		const mayApprove = await Promise.all(persons.map((person) => approves(person, at, ctx)));
		return persons.filter((_, i) => mayApprove[i]);
	} finally {
		everyone.release();
	}
}

/** Whether a yes came from someone who still approves commands. */
export async function isApproved(request: RequestId, at: At, ctx: Ctx<PiRoamPrincipal>): Promise<boolean> {
	const held = await ctx.get(RequestOutcomeOf, { request });
	try {
		const outcome = await until(held.outcome, () => true, ctx);
		if (outcome.kind !== "resolved") return false;
		for (const { person, answer } of outcome.answers)
			if (isYes(answer) && (await approves(person, at, ctx))) return true;
		return false;
	} finally {
		held.release();
	}
}

const isYes = (answer: unknown) =>
	typeof answer === "object" && answer !== null && "allow" in answer && answer.allow === true;

async function approves(person: PersonId, at: At, ctx: Ctx<PiRoamPrincipal>): Promise<boolean> {
	return (await ticksOf(person, at, ctx)).includes("approve") && (await maySend(person, at.workspace, ctx));
}

async function ticksOf(person: PersonId, { workspace, document }: At, ctx: Ctx<PiRoamPrincipal>) {
	const things = await ctx.get(Things, {});
	const callerKey = callerKeyOf({ kind: "person", person });
	return (await things.answerOf({ workspace, thing: document, callerKey }, ctx))?.ticks ?? [];
}
