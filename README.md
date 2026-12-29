# Marginalia

A [Pi Roam](https://earendil.com/posts/pi-roam/) plugin for discussing documents with other people and the session's agent. A document is Markdown; people
start threads on its words, beside the text.

## Install

Needs Pi Roam 1.12 or later.

```sh
pi-roam plugin install git:github.com/gefersonhess/marginalia
```

Then open a session, choose **+ New**, and pick **Discussion document**. Press **Edit text** to write it and **Publish…** when it is ready, or ask the
agent: "make a discussion document about …".

To discuss with others, use Pi Roam's **Share** on the session and send an invite. They need to reach your Pi:
`pi-roam login --radius` turns on remote access.

| Role | May |
| --- | --- |
| Viewer | read |
| Participant | also comment, resolve, ask the agent, draw on canvases |
| Editor | also write and publish new versions, fix words, remove threads, add canvases, and press **Sync now** |
| Admin | also choose the repository a discussion is synced to |

Share the session with people who may use its agent freely and draw on its canvases. Share only the document with everyone
else: they discuss it and ask the agent too, but it needs an approval before it does more than read the document and answer.
The request goes to the Inbox of the people who approve commands, with the question and the exact command.

Under **More roles** in the document's **Share**, an Admin can also give:

| Permission | Means |
| --- | --- |
| Agent may read the project for them | answers that read the project's files need no approval |
| Agent may run commands for them | answers that run anything need no approval |
| Approves commands | gets the requests. They need to be a Participant in the session too |

The last two are close to a terminal on your machine. Admins have all three.

## What it does

- **Reading.** **Read** shows the text with a small mark in the margin for each thread: a number while it is open, a check
  once it is resolved. Press a mark to open its thread. **Discuss** lists all threads beside the text.
- **Threads.** Select words and press Comment. Replies stay on one level. **Side thread** starts a level under a comment,
  as deep as you like. A side thread opens on its own, with the comment it is about on top and the way back above it.
- **Resolve.** Any level can be resolved, and the agent summarizes it. A resolved thread opens on its
  summary, and from there to the original comments. A new reply reopens it.
- **The agent.** Tick "The agent replies here" on a comment, and it answers in the thread for everyone. **Ask agent**
  shows the answer to you first; you can post it. Both go through the session's agent and use its model, and only work for
  documents that live in a session. They show in the session's chat, or for someone who can't write there, in a
  conversation of their own beside it.
- **Canvas.** Add a canvas to a comment, and everyone draws on it in the thread. The agent can make and draw on one too.
- **Diagrams.** Mermaid works in the document and in comments.
- **Drafts.** **Edit text** opens a draft that only you see. It is saved as you type, and stays until you publish or discard
  it. When someone else publishes first, their changes go into your draft; if you both changed the same sentence, you choose.
- **Publishing.** A **revision** first lists every thread, and suggests removing the resolved ones whose words changed. A
  **small fix** is for typos and wording, and leaves the threads alone. A removed thread moves to the end of the document,
  where it can still be read and put back.
- **Pending fixes.** An Editor selects words, presses **Fix** and writes better ones. The fixes wait on a list that all
  Editors share, until one of them publishes them together or takes them along with a revision.
- **Proposed changes.** On a resolved thread with a summary, an Editor presses **Propose a change**, and the agent writes what
  the thread settled into the text. Only that Editor sees the proposal. They can reword it, then add it to the pending fixes
  or discard it.
- **An editor for Markdown.** Drafts and comments take shape as you type, and **Write**, **Both** and **Read** show the
  Markdown, how it reads, or the two together. `/` on an empty line inserts a table, a list or a diagram. Selected words and
  tables get a toolbar, Tab goes from cell to cell, and cells pasted from a spreadsheet become a table. Enter goes on with a
  list, Ctrl/Cmd+B, I and K format words, and pasting a web address over words links them.
- **Find, replace and an outline.** Ctrl/Cmd+F finds and replaces words in a draft. **Outline** lists the headings, to go to one,
  or in a draft to move a whole section. **Keyboard shortcuts** lists the editor's keys.
- **Links.** Type `[[` in a text or a comment to link another document, or paste what **Copy link** gives on a document or a
  thread. **Linked from**, at the end of a document, lists what links to it with the words around each link, from
  documents you may open.
- **New documents from a thread.** **New document** in a comment's box makes one, for people who may make documents
  in that place. The comment links to it, and it links back.
- **Versions.** Everything published is a version. A thread stays with its words while most of them survive ("Text edited" shows
  the old ones). Once they are gone, the thread's mark stays at that place and opens it with the old text. The version menu
  opens every version with its threads. A comment made on another version than the one its thread started in names it, as in
  "Maya, on version 3".

## Keep a discussion in a repository

An Admin opens the document's settings and chooses a repository, on any machine Pi Roam reaches, and a folder in it such as
`docs/discussions/job-queue`. From then on Marginalia writes the discussion there after ten quiet minutes, and **Sync now**
does it at once. The line under the text's bar says how the copy stands.

| | Files in the working copy | Commits on a branch of its own |
| --- | --- | --- |
| Writes | beside the code; you commit and push | without touching your working copy |
| Pushes | never | to `origin`, if an Admin turned it on |

Anyone who can open the repository reads the whole discussion, whatever their role in Pi Roam.

The copy goes one way. When someone edited one of its files by hand, Marginalia stops and says which, until an Editor chooses
**Write over it**. It never writes into a folder that holds something else.

You can also ask the session's agent:

- "Export this discussion to the repo" writes the same files once.
- "Import the discussion in docs/discussions/job-queue" makes a new document from them, to read, navigate and go on
  discussing. It doesn't merge into one you already have.

[`examples/job-queue`](examples/job-queue/README.md) is a synced discussion:

- `README.md` has the decisions, the open questions and the removed threads. Agents and people start there. The
  [`README.md` above it](examples/README.md) lists every discussion in the folder.
- `document.md` is the newest text, `versions/` holds the earlier ones, and `discussion.yaml` says who wrote them.
- `threads/` holds a YAML file per thread: a log of its comments, and of who resolved, reopened or removed it.

To have agents look there by themselves, add the line that the settings show to the repository's `AGENTS.md`.

Every thread and comment has an id that never changes, in the files and in Marginalia (**Copy thread ID**), so a commit or
a message to an agent can name it. Imported people show as "imported": their names come from the files, not from accounts.
Answers nobody posted stay out, and a canvas leaves only a note that it was there.

## Develop

[`docs/design.md`](docs/design.md) says how it is meant to work and why.

Needs Node 26.15 or later.

```sh
npm install --ignore-scripts
npm run format
npm run check
npm test
npm run test:page   # needs Chrome or Chromium; CHROMIUM_BIN names one it doesn't find
```

## License

[MIT](LICENSE)
