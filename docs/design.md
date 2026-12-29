# Marginalia's design

What Marginalia is meant to do, and why. Everything marked **Built** is in the code today. What isn't decided is at the end.

When the code and this document disagree on a **Built** part, the code is right and this document needs fixing.

## The idea

People and agents read a document together and discuss it in threads beside the text. Most of the
time people read, so the text gets the room and the threads stay small until someone opens one.

Pi Roam holds the living document. A repository can hold a copy of it, which agents read and which can bring a discussion
back.

## Reading and discussing (Built)

- A thread starts on words in the text. A small mark in the margin beside them opens it: the number of comments while it is
  open, a check once it is resolved, and a dot on the check while one of its side threads is still open.
- **Read** shows the text, and one open thread beside it. **Discuss** lists all threads there instead, the open ones first.
  Switching doesn't move the text.
- On a narrow screen the open thread lies over the bottom of the text, below its words. **Discuss** takes the text's place.
- Comments in a thread are on one level. **Reply** stays in the thread. **Side thread** starts a new level under a comment,
  as deep as people want.
- Under its comment a side thread is a box with its state and its summary or last comment. Pressing it shows that side
  thread alone, in the same place, with its comment on top. Above that, the levels it is in lead back.
- Every thread, also a side thread, can be resolved. It then shows a summary, and opens to the full discussion. A new
  reply reopens it.
- Every thread and comment has a permanent ID.
- Comments can hold Mermaid diagrams and Pi Roam canvases.
- Comments are only added, never edited.

### Threads and versions (Built)

A document has numbered versions. A word-by-word diff moves each thread to its words in the next version:

| The words | The thread |
|---|---|
| didn't change, or moved | stays on them |
| changed, more than half survive | stays, labelled "Text edited", with the old wording |
| are gone | keeps its mark near where they were, which opens it with the old text |

If the words come back later, so does the thread.

## Drafts and publishing (Built)

An Editor writes a draft and publishes it as the next version.

- Each Editor has a draft of their own. Others see that they are editing, not the text.
- When someone else publishes first, the draft says so and takes in their changes. Edits to different passages combine by
  themselves. If both changed the same passage, the Editor sees both and chooses. A passage is a sentence, or a line without
  one.

There are two ways to publish:

| | Small fix | Revision |
|---|---|---|
| For | typos, wording | changes to the content |
| After version 3 | version 4, marked "Small fix" | version 4 |
| Threads | stay as they are | reviewed first |

Both take the next whole number, so the stored versions and the file names stay as they are. Versions from before 0.3 have no
mark and count as revisions.

If a small fix changes words a thread is on, Marginalia suggests a revision instead.

### Pending fixes (Built)

A typo doesn't need a version of its own. **Pending fixes** is one list per document, which every Editor sees and can add to.
A larger rewrite stays in the Editor's own draft, which only they see.

- An Editor selects words, presses **Fix** and writes the new ones, as Markdown. Two fixes can't change the same words.
- A fix shows the old and the new words and who made it. Any Editor can take one off the list.
- Any Editor can publish the list as one small fix. Whoever publishes a revision can take the fixes along.
- The version's note names the people whose fixes are in it.
- If the text under a fix changed meanwhile, the fix says so and stays out until an Editor redoes or removes it.
- Everyone else sees the published text only.

### Proposing a change from a thread (Built)

What a resolved thread settled often belongs in the text. An Editor presses **Propose a change** beside its summary, and the
agent writes new words for one passage.

- It works on every resolved level with a summary, in the newest version. The agent reads the comments too, not only the
  summary.
- The proposal shows under the summary, to that Editor alone: the words as they are, and the new ones to edit. They add it to
  the pending fixes, as theirs, or discard it.
- Nothing reaches the text by itself. The fix goes out like any other, and **Publish in a revision…** on the list leads to the
  Editor's draft, which takes the fixes along.
- If the text already says it, the agent says so instead.
- If the passage changed meanwhile, the proposal says so and can't be added. A reply that reopens the thread drops it.

### Reviewing the threads (Built)

Before a revision goes out, the Editor sees every thread with a suggestion:

| Thread | Suggestion |
|---|---|
| Open | keep, whatever happened to its words |
| Resolved, words unchanged | keep |
| Resolved, words changed or gone | remove |

The rules work without the agent. The agent can be asked for more, such as "Which threads does my draft settle?". It reads the
draft only while a question about it waits, and the answer goes to its Editor alone, who always decides. The review looks at the final text, after other people's changes were taken in.

### Removed threads (Built)

A removed thread leaves the text and the margin and goes to **Removed threads**, at the end of the document. It shows its
summary and "Added in version 1, removed in version 4", and opens to the full discussion. An Editor can put it back. Until then
nobody can add to it. In the versions before its removal it still shows in its place.

A mark without words then remains only for a thread that was kept although its words are gone.

## Typing Markdown (Built)

A draft and a comment are typed as Markdown, in an editor that keeps its marks in sight and gives them shape: a heading is
large, a done item is struck through, a list's marks are coloured by depth. **Write**, **Both** and **Read** choose between the
Markdown, how it reads, and the two together. A draft opens with both, and on a phone, as in a comment, with the Markdown alone.

| | |
|---|---|
| Enter in a list | begins the next bullet, number or open checkbox, and counts the items below on |
| Enter in an empty item | leaves the list, one level at a time |
| Tab, Shift+Tab in an item | puts it inside the item above, or takes it out, with what it holds |
| Ctrl/Cmd+B, I, K | bold, italic and a link on the selected words. B and I also take the mark off |
| `*`, `_` or a backtick over selected words | goes around them |
| A web address pasted over selected words | makes a link of them |
| `/` on an empty line | lists what can go there: headings, lists, a table, a quote, a code block, a diagram, a divider |
| Selecting words | shows a toolbar for the marks, and for making the lines a heading, quote or list |
| The caret in a table | shows a toolbar that aligns, moves, adds and deletes rows and columns, and lines the table up |
| Tab, Shift+Tab in a table | goes to the next or the previous cell. After the last cell it adds a row |
| Cells pasted from a spreadsheet | become a table, with columns of numbers on the right |

Tab leaves the field, as it does on the rest of the page, when there is no item to go inside and no table. Shift+Enter is always
only a new line. Inside a code block, Enter, Tab and paste do what they always do. Undo takes back every one of these.

**Find and replace** opens with Ctrl/Cmd+F in a draft, or from the bar above it. It starts with the selected words. Enter and
Shift+Enter go to the next and the previous match, and Escape goes back to the text. The browser's own search isn't enough:
a long draft only has the lines near what is in sight on the page. In a comment, and in **Read**, the browser's search opens.

**Outline** lists the document's headings and leads to one, while reading and in a draft. In a draft it also moves a section up or
down, with all that is under it, past the next section of the same level. A section stays inside the one around it.

**Keyboard shortcuts**, beside **Write**, **Both** and **Read**, lists the keys, also those of the editor that nothing else tells:
moving, copying and deleting a line. It is hidden on a device with only a touch screen.

The editor is CodeMirror, which Marginalia brings along. Pi Roam's own `TextEditor` is made for texts that several people type in
at once, and can't be extended. It sits in a shadow root, because the page's rules for styles refuse CodeMirror's elsewhere.

## Links between documents (Built)

A document's text and any comment can link to another document, or to one thread in it. Every document shows what links to
it, as Obsidian's backlinks do.

**Making a link.** Typing `[[`, or pressing **Link document**, lists the documents the writer may open. More letters narrow the
list, and Enter takes one. **Copy link**, on a document and on an open thread, copies a link to paste into any text or comment.

**Following a link.** It opens the document, and a link to a thread also opens the thread. If the reader may not open the
document, or it is gone, only the words are left. Marginalia doesn't say which of the two it is. A link never gives access, but
its words are there for everyone who reads the text around it.

**Linked from**, at the end of a document, lists the documents that link to it. Under each it shows the words around the link,
from the newest text or from a comment. A reader gets only what stands in documents they may open; the server leaves out the rest.
It is asked for whenever it comes into view.

A link is Markdown: `[Job queue](marginalia:<document id>)`, with `/<thread id>` after it for a thread. It keeps the words it was
written with. If it showed the current name, a rename would move every thread after it in the text. The current name shows on
hovering.

### A new document from a thread

**New document** in a comment's box makes one in the same place and names it. The comment links to it, and its first line links
back to the thread. When the comment starts the thread, the thread isn't there yet, so that line links to the document, and
**Linked from** leads to the thread. Nothing is moved: the thread keeps its comments and stays open.

It needs the right to make documents in that place, which an Editor there has. The people of the place can open the new document.
Someone invited only to the first one can't, until it is shared with them; the box says so.

The agent does the same when a person asks, and lists the links to a document with its `backlinks` tool. Answering someone who
needs approval, it gets that before it makes or reads another document.

### Left out

- Obsidian's unlinked mentions: places that name a document without linking to it.
- A graph of all links.
- Links to one version. A link opens the newest.

## The copy in a repository (Built)

The copy goes one way, from Pi Roam to the repository. Nothing is merged back, so there are no conflicts to solve. An import
makes a new document from a copy, to restore or to look at a discussion.

The agent can also write the same files once, and makes the document of an import.

### Files

```
docs/discussions/
  README.md             every discussion, with its open questions
  job-queue/
    README.md           decisions, open questions, removed threads, linked documents
    discussion.yaml     the document's ID, its title and its versions, small fixes marked
    document.md         the newest text
    versions/1.md       older texts
    threads/
      retry-three-times-eab87a929d92.yaml
```

Links stay in the files as they were written. The discussion's `README.md` lists them under **Linked documents**, and leads to a
document that is synced beside this one. The others show their ID. An imported document has a new ID, so links go on leading to
the original.

Both `README.md` files are generated. An import reads the YAML files and the texts, never a `README.md`.

An agent reads `docs/discussions/README.md` to find a discussion, then that discussion's `README.md` for the decisions, and
opens a thread only for the reasons. A line in the repository's `AGENTS.md` should point there. Marginalia suggests the line
and doesn't write it.

### A thread's file

A thread is a log: each thing that happens is an entry with its own ID, and entries are only added.

```yaml
thread: eab87a929d92
selected_text: retry three times
position: 25-42
started_in: 1
status: open
log:
  - id: 1f0c5a7be913
    type: comment
    author: Maya
    timestamp: 2026-12-14T09:12:00Z
    version: 1
    text: Three is too few for email.
  - id: c4d81e6620fa
    type: comment
    in: 1f0c5a7be913
    author: Omar
    timestamp: 2026-12-14T09:20:00Z
    version: 1
    text: How long was the last outage?
  - id: 7be2904fd13a
    type: comment
    in: 1f0c5a7be913
    reply_to: c4d81e6620fa
    quote: the last outage
    author: Maya
    timestamp: 2026-12-14T09:31:00Z
    question: How long was the email outage in November?
    version: 2
    text: Two hours, says the incident report.
  - id: 90ab37d5e2c8
    type: resolve
    in: 1f0c5a7be913
    author: Ana
    timestamp: 2026-12-14T09:41:00Z
    summary: Two hours, so we need a growing delay.
```

- `in` names the comment whose side thread the entry is in. Without it, the entry is in the main thread. The log stays one
  flat list however deep the side threads go.
- `position` is where the selected words start and end in the text of version `started_in`, counted as people read it,
  without Markdown marks. When the words occur more than once, an import takes the ones closest to it.
- The types are `comment`, `resolve`, `summary`, `reopen`, `remove` and `restore`. A `summary` is one written
  after the thread was resolved, such as the agent's; the newest one counts. A reply adds a `reopen` before it for every
  resolved level it reopens: its own and those above.
- `status` is `open`, `resolved` or `removed`. It is worked out from the log, so that a reader needn't. An import ignores it.
- `selected_text`, `author`, `timestamp` and `text` are named as in [Sidemark](https://sidemark.org/specification.html). The
  format isn't Sidemark's: that has no side threads with a summary of their own.

Marginalia records these entries, and the version of each comment (Built). Threads resolved before it did
have a `resolve` entry without an author or a time.

These fields are there only when they apply:

| Field | On | Says |
|---|---|---|
| `diagram: true` | the thread | it is on a whole diagram, whose source is the `selected_text` |
| `version` | a comment | the version its author was reading; comments from before this was recorded have none |
| `version` | a `remove` entry | the version that no longer had the thread |
| `reply_to` | a comment | the comment it answers, on the same level |
| `quote` | a comment | the words it picks out of the comment it answers, or of the one whose side thread it is in |
| `question` | a comment | the `text` is the agent's answer to this question, and `author` is who posted it |
| `agent: true` | any entry | the agent wrote it itself. A person may be called "Agent" too |
| `canvas` | a comment | the ID of the canvas shown in it |

Marginalia shows a comment's version, as in "Maya, on version 3", only when it isn't the one the thread started in
(Built).

Drawings on canvases and the agent's private answers are not in the files. An import leaves a note where a canvas was.
Apart from canvases, exporting an imported discussion gives the same thread files again.

### Syncing (Built)

- An Admin chooses the repository, and a folder or a branch.
- After a change, Marginalia waits for about 10 quiet minutes, then writes the files. **Sync now** writes them at once. With
  no change it writes nothing. A machine that is off, or a push that fails, is tried again ten minutes later.
- The document shows one line: "Synced to docs/discussions/job-queue, 5 minutes ago" or "4 changes not synced yet".
- If a synced file was edited by hand, Marginalia stops and says so instead of writing over it. An Editor can then choose
  to write over it.
- It never writes into a folder that holds something else, nor to a branch that a working copy has checked out. The commit would
  leave that copy behind its branch.

| | A folder (default) | A branch of its own |
|---|---|---|
| Writes | files in the working copy | commits, without touching the working copy |
| Commits | people do | Marginalia does |
| Pushes | people do | only when an Admin turned it on |
| Agents see it | beside the code | only when told where to look |

Until it is pushed, the copy is only on that machine.

**The repository has its own readers.** Anyone who can open it reads the whole discussion, whatever their role in Pi Roam. The
setting says so, and that in a public repository this is everyone. It doesn't find out whether a repository is public.

## Who may do what

The roles are Pi Roam's, given in **Share** to a person, a group or through an invite link. Each includes the ones above it.

| Role | May |
|---|---|
| Viewer | read the text, threads, summaries, old versions, removed threads, and links from documents they may open |
| Participant | comment, start threads and side threads, resolve and reopen any thread, ask the agent, draw on canvases |
| Editor | write a draft, ask for a change from a thread, add and publish pending fixes, publish, remove threads and put them back, add canvases, **Sync now** |
| Admin | share the document, choose where it syncs, turn on pushing |

The agent comments, resolves, publishes and removes threads only when a person asks. It doesn't see the pending fixes.
It proposes changes to the text, and an Editor adds them.

### Asking the agent (Built)

Someone who may write to the Pi session the document lives in already has its agent do anything there, so their questions go
into the session's chat, without approval. Every other Participant may ask too, and the agent asks for approval before it does
more than read the document and answer.

1. A Participant asks in a thread, and the agent wants to run `npm test`.
2. The agent stops, and the thread says it waits for approval.
3. The people who approve commands get a request in their Inbox, with the question and the exact command.
4. The first answer counts. Allowed, that command runs, and nothing else. Declined, the agent answers with what it knows.

If nobody can approve, the agent says so in the thread. After a day without an answer it stops waiting and says that.

Each such question runs in a conversation of its own in the session. So a waiting one doesn't hold up the session's chat, and
one person's permissions never apply to another's question. It shows beside the chat as "Ben: Why three?" and is put away when
answered.

A type of request in Pi Roam says only which role may answer, but a single request can name the people it goes to. Marginalia's
server finds who has "Approves commands" on the document, through a group too, and names them. They also need to be
Participants in the session. The list is fixed once a request is sent: someone given the permission later gets the next one.
Someone who lost it can still answer, so Marginalia checks who answered before the command runs.

The approval covers every tool, not only commands, since another tool could change a file too. Without it the agent only gets
Marginalia's own tools to read this one document, reply, answer, summarize and propose a change. It covers reading project
files as well: someone could ask what is in `.env`, and the answer would be in the thread. The project's `AGENTS.md` is an
exception. Pi Roam gives it to every conversation of the session, so an answer can repeat what it says.

Three permissions of Marginalia's own lift this. They are given in **Share** beside the role, on a document or on a place for
everything below it:

| Permission | Who has it |
|---|---|
| Agent may read the project | gets answers that read project files, without approval |
| Agent may run commands | gets answers that run commands, without approval |
| Approves commands | gets the requests, and allows or declines them |

For example:

| Group | Role | Permissions |
|---|---|---|
| Friends | Participant | none |
| Team | Participant | Agent may read the project |
| Maintainers | Editor | all three |

"May read the project" covers paths inside it. A path that leads out of it, or starts at the machine's root, needs approval.

"Agent may run commands" and "Approves commands" are close to giving someone a terminal on the machine. Only Admins give them,
with that warning beside them.

## What was tried first

Five things rested on Pi Roam's code and had never been run. All five work, and tests on a real server cover them:

1. A plugin's server writes files on a machine without the agent, and runs `git` there (`test/sync.test.ts`).
2. A gate pauses a tool call until a person answers in the Inbox (`test/apart.test.ts`, as the rest).
3. The gate covers every tool, also calls inside a script.
4. A request goes only to the people with "Approves commands", through a group too.
5. Each question runs in a conversation of its own.

## Order of work

1. Record who resolved or reopened a thread, and when, and which version a comment's author was reading. Neither can be filled
   in afterwards. (Built)
2. The YAML files and both `README.md` files, with **Sync now** to a folder. They replace the Markdown export and its example,
   and 0.3.0 can be released after this. (Built)
3. Syncing by itself. (Built)
4. Syncing to a branch, with pushing. (Built)
5. Asking the agent with approval, and the three permissions. (Built)
6. Drafts, pending fixes, publishing, the review and removed threads. (Built)
7. Links between documents, **Linked from**, and new documents from a thread. (Built)
8. Help with typing Markdown. (Built)

## Still open

- Whether a document may live elsewhere in the repository, such as `docs/rfcs/job-queue.md`, instead of `document.md` in its
  discussion's folder. This waits: an optional path in `discussion.yaml` can be added later without changing the other files.
