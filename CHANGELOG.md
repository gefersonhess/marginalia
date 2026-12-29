## [0.3.0]

### Added

- A discussion syncs to a repository, as YAML and Markdown files that agents read: into a folder of the working copy, or as
  commits on a branch of its own, pushed if you want. An Admin chooses where, in the document's settings. It goes by itself
  after ten quiet minutes, or at once with **Sync now**.
- The agent exports a discussion to a folder in the same files, and imports it back as a new document.
- Every Participant of a document can ask the agent, also without a place in its session. The agent then gets approval
  before it does more than read the document and answer. Three permissions in **Share** say whose questions may read the
  project or run commands without that, and who approves.
- Drafts. **Edit text** opens a draft only its Editor sees, and publishing makes it the next version. What others publish
  meanwhile goes into the draft, and a sentence both changed is the Editor's choice.
- Two ways to publish: a small fix, and a revision with a decision for every thread. Threads a revision removes move to the
  end of the document, where an Editor can put them back.
- Pending fixes: Editors fix words on a list they share, and publish them together, as a small fix or in a revision.
- **Propose a change**, on a resolved thread: the agent writes what the thread settled into the text, and an Editor looks it
  over before it goes to the pending fixes.
- Links between documents, and to one thread of a document. Type `[[` in a text or a comment, or paste what **Copy link**
  gives. **Linked from** lists what links to a document, with the words around each link.
- Help with typing Markdown, in a draft and in comments. Enter goes on with a list, Tab puts an item inside the one above,
  Ctrl/Cmd+B, I and K make bold, italic and links, and a web address pasted over words makes a link of them.
- An editor for Markdown in drafts and comments: the text takes shape as it is typed, `/` on an empty line inserts tables,
  lists, diagrams and more, and selected words and tables have a toolbar. Tab goes from cell to cell, and cells pasted from a
  spreadsheet become a table. **Write**, **Both** and **Read** show the Markdown, how it reads, or the two together.
- Find and replace in a draft, with Ctrl/Cmd+F.
- **Outline** lists a document's headings and leads to one. In a draft it also moves a section up or down.
- A list of the editor's keyboard shortcuts.
- **New document** in a comment's box starts a document from a thread, with links both ways.
- The agent's `backlinks` tool lists the links to a document.
- Copy thread ID, on an open thread and an open side thread.
- Marginalia records who resolved or reopened a thread and when, and which version a comment's author was reading. A
  comment made on another version than its thread's says so. The agent's reply tool needs that `version`.

### Changed

- The document page is made for reading. The text is larger, and threads are small marks in the margin that open one at a
  time. **Read** and **Discuss** switch between the text alone and the text with a list of all threads. The buttons for the
  previous and next thread, and for hiding comments and summaries, are gone.
- A resolved thread's summary shows when its thread is opened, no longer in the text.
- A side thread opens on its own, with the comment it is about on top and the way back above it.
- The page works on a phone.
- The agent's `save` tool is now `publish`, and can mark a small fix and remove threads.

### Fixed

- A wide table in a document scrolls on a narrow page. It used to break its words.
- A column aligned to the right or the center shows that way in a document.
- Resolving a thread that someone just resolved no longer clears its summary.

## [0.2.0]

### Changed

- The plugin is now called Marginalia. Documents made under its earlier name, Sepah, don't show in it.

## [0.1.1]

### Fixed

- Starting a thread, or asking the agent about selected words, no longer scrolls the text to the top.

## [0.1.0]

### Added

- First version: threads, side threads, summaries, versions, canvases in comments, and the agent in the discussion.
