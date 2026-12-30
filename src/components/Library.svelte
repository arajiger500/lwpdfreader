<script lang="ts">
  import Icon from './Icon.svelte';
  import { papers, type Notebook, type DocumentMeta } from '../lib/types';
  let {
    documents,
    busy,
    status,
    usage,
    theme,
    onImport,
    onCreate,
    onOpen,
    onDelete,
    onExport,
    onRestore,
    onTheme,
    onPersist,
  }: {
    documents: DocumentMeta[];
    busy: boolean;
    status: string;
    usage: string;
    theme: string;
    onImport: (f: File) => void;
    onCreate: (name: string, book: Notebook, count: number) => void;
    onOpen: (d: DocumentMeta) => void;
    onDelete: (d: DocumentMeta) => void;
    onExport: () => void;
    onRestore: (f: File) => void;
    onTheme: () => void;
    onPersist: () => void;
  } = $props();
  let dialog: HTMLDialogElement;
  let name = $state('');
  let paper = $state<Notebook['paper']>('Lined');
  let count = $state(20);
  function create(e: SubmitEvent) {
    e.preventDefault();
    if (!name.trim() || !Number.isInteger(count) || count < 1 || count > 200) return;
    dialog.close();
    onCreate(name.trim(), { version: 1, paper, seed: crypto.randomUUID() }, count);
    name = '';
  }
  let picker: HTMLInputElement, restore: HTMLInputElement;
  let query = $state('');
  let drag = $state(false);
  const filtered = $derived(
    documents.filter((d) => d.name.toLowerCase().includes(query.toLowerCase())),
  );
  const bytes = (n: number) =>
    n < 1024 * 1024 ? Math.round(n / 1024) + ' KB' : (n / 1024 / 1024).toFixed(1) + ' MB';
</script>

<div class="library-shell">
  <header class="library-header">
    <a class="brand" href="/" onclick={(e) => e.preventDefault()} aria-label="LWPDFReader library"
      ><span class="brand-mark"><Icon name="book" size={23} /></span><span
        >LWPDF<span class="brand-light">Reader</span></span
      ></a
    >
    <div class="header-actions">
      <span class="offline-label"><span></span> Local & private</span><button
        class="icon-button"
        aria-label="Toggle theme"
        onclick={onTheme}><Icon name={theme === 'dark' ? 'sun' : 'moon'} /></button
      >
    </div>
  </header>
  <main class="library-main">
    <div class="library-intro">
      <div>
        <p class="eyebrow">YOUR READING SPACE</p>
        <h1>
          Library<span class="document-count">{documents.length.toString().padStart(2, '0')}</span>
        </h1>
        <p class="muted">A quiet place for big ideas.</p>
      </div>
      <div class="create-actions">
        <button class="secondary-button" disabled={busy} onclick={() => dialog.showModal()}
          ><Icon name="pen" size={18} /> New notebook</button
        >
        <button class="primary-button" disabled={busy} onclick={() => picker.click()}
          ><Icon name="plus" size={19} /> Import PDF</button
        >
      </div>
    </div>
    <input
      class="visually-hidden"
      type="file"
      accept="application/pdf,.pdf"
      bind:this={picker}
      aria-label="Import PDF file"
      onchange={(e) => {
        const f = e.currentTarget.files?.[0];
        if (f) onImport(f);
        e.currentTarget.value = '';
      }}
    />
    <input
      class="visually-hidden"
      type="file"
      accept="application/json,.json"
      bind:this={restore}
      aria-label="Import annotation backup"
      onchange={(e) => {
        const f = e.currentTarget.files?.[0];
        if (f) onRestore(f);
        e.currentTarget.value = '';
      }}
    />
    {#if busy}<div class="import-progress" role="status">
        <span class="spinner"></span>{status}
      </div>{/if}
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <section
      class="library-content"
      class:dragging={drag}
      ondragover={(e) => {
        e.preventDefault();
        drag = true;
      }}
      ondragleave={() => (drag = false)}
      ondrop={(e) => {
        e.preventDefault();
        drag = false;
        const f = e.dataTransfer?.files[0];
        if (f && !busy) onImport(f);
      }}
      aria-label="PDF library"
    >
      {#if documents.length}
        <div class="library-list-tools">
          <span>RECENTLY OPENED</span><label class="search"
            ><Icon name="search" size={17} /><input
              aria-label="Search library"
              bind:value={query}
              placeholder="Find a document"
            /></label
          >
        </div>
        <div class="document-table-heading">
          <span>DOCUMENT</span><span>READING PROGRESS</span><span>SIZE</span><span></span>
        </div>
        {#each filtered as doc (doc.id)}{@const percent = Math.round(
            (doc.progress.page / doc.pageCount) * 100,
          )}
          <div class="document-row">
            <button
              class="document-open"
              disabled={busy || (!doc.available && !doc.notebook && !doc.board)}
              onclick={() => onOpen(doc)}
              ><span class="pdf-cover"
                ><Icon name={doc.notebook ? 'book' : 'file'} size={27} /><small
                  >{doc.board ? 'BOARD' : doc.notebook ? 'NOTES' : 'PDF'}</small
                ></span
              ><span class="document-name"
                ><strong>{doc.name.replace(/\.pdf$/i, '')}</strong><small
                  >{#if doc.board}Unlinked whiteboard{:else}{doc.pageCount.toLocaleString()} pages{doc.notebook
                      ? ' · ' + doc.notebook.paper
                      : !doc.available
                        ? ' · Import the original PDF to reconnect'
                        : ''}{/if}</small
                ></span
              ></button
            >
            <div class="reading-progress">
              <span
                >Page {doc.progress.page} <small>of {doc.pageCount.toLocaleString()}</small></span
              >
              <div class="progress-track"><i style:width={percent + '%'}></i></div>
            </div>
            <span class="document-size">{bytes(doc.size)}</span><button
              class="icon-button delete-document"
              aria-label={'Remove ' + doc.name}
              onclick={() => onDelete(doc)}
              disabled={busy}><Icon name="trash" size={18} /></button
            >
          </div>
        {/each}
        {#if !filtered.length}<p class="empty-search">No documents match “{query}”.</p>{/if}
      {:else}
        <div class="empty-library">
          <div class="empty-book"><Icon name="book" size={50} /></div>
          <p class="eyebrow">LESS FRICTION. MORE FOCUS.</p>
          <h2>Your next chapter starts here.</h2>
          <p>
            Bring your textbooks, papers, and everything<br class="desktop-break" /> worth a closer read.
            Pick up exactly where you left off.
          </p>
          <button class="secondary-button" disabled={busy} onclick={() => picker.click()}
            ><Icon name="import" size={18} /> Choose your first PDF</button
          ><small>Or drop a PDF here · Your files stay on this device</small>
        </div>
      {/if}
    </section>
    <div class="library-bottom">
      <div class="privacy-note">
        <Icon name="shield" size={20} />
        <div>
          <strong>Made for your device. Kept on your device.</strong>
          <p>No account. No uploads. Read and annotate offline.</p>
        </div>
      </div>
      <div class="backup-actions">
        <button class="text-button" disabled={busy || !documents.length} onclick={onExport}
          ><Icon name="export" size={17} /> Export backup</button
        ><button class="text-button" disabled={busy} onclick={() => restore.click()}
          ><Icon name="import" size={17} /> Restore backup</button
        >
      </div>
    </div>
    <div class="storage-note">
      <span
        >{usage} Browser storage can be cleared by iPadOS. Export regular annotation backups; keep your
        original PDFs.</span
      ><button class="text-button" onclick={onPersist}>Protect local storage</button>
    </div>
  </main>
  <footer class="library-footer">
    <span>LWPDFReader</span><span>Room to read. Space to think.</span><span>1.0</span>
  </footer>
</div>
<dialog class="dialog notebook" bind:this={dialog} aria-labelledby="new-title">
  <form onsubmit={create}>
    <h2 id="new-title">New notebook</h2>
    <label
      >Title<input
        type="text"
        placeholder="Notebook title"
        maxlength="150"
        required
        bind:value={name}
      /></label
    >
    <fieldset>
      <legend>Paper</legend>
      <div class="papers">
        {#each papers as option}
          <button type="button" aria-pressed={paper === option} onclick={() => (paper = option)}>
            <span class={option}></span>{option}
          </button>
        {/each}
      </div>
    </fieldset>
    <label>Pages<input type="number" min="1" max="200" required bind:value={count} /></label>
    <div class="create-actions">
      <button class="secondary-button" type="button" onclick={() => dialog.close()}>Cancel</button>
      <button class="primary-button" disabled={busy || !name.trim()}>Create notebook</button>
    </div>
  </form>
</dialog>

<style>
  .create-actions {
    display: flex;
    gap: 10px;
    justify-content: flex-end;
  }
  .notebook {
    width: min(430px, 94vw);
    border: 0;
    color: var(--ink);
  }
  .notebook::backdrop {
    background: #111b18a1;
  }
  form {
    display: grid;
    gap: 22px;
  }
  form label,
  legend {
    font-size: 13px;
    font-weight: 500;
  }
  form label {
    display: grid;
    gap: 8px;
  }
  form input {
    min-width: 0;
    width: 100%;
    padding: 10px 12px;
    border: 1px solid var(--line);
    border-radius: 8px;
    background: var(--paper);
    font-size: 16px;
  }
  fieldset {
    border: 0;
    min-width: 0;
    margin: 0;
    padding: 0;
  }
  .papers {
    display: grid;
    grid-template-columns: repeat(4, 1fr);
    gap: 6px;
    margin-top: 10px;
  }
  .papers button {
    display: grid;
    gap: 8px;
    padding: 7px;
    border-radius: 8px;
    border: 1px solid var(--line);
    font-size: 12px;
  }
  .papers button[aria-pressed='true'] {
    outline: 2px solid var(--accent);
    background: var(--hover);
  }
  .papers span {
    display: block;
    aspect-ratio: 0.8;
    border-radius: 3px;
    border: 1px solid #e1e4e7;
    background-color: white;
    background-size: 9px 9px;
  }
  .Lined {
    background-image: linear-gradient(#d2dbe2 1px, transparent 1px);
  }
  .Grid {
    background-image:
      linear-gradient(#d2dbe2 1px, transparent 1px),
      linear-gradient(90deg, #d2dbe2 1px, transparent 1px);
  }
  .Dotted {
    background-image: radial-gradient(#91aabb 1px, transparent 1px);
  }
  @media (max-width: 700px) {
    .library-intro {
      align-items: flex-start;
      flex-direction: column;
      gap: 23px;
      padding-bottom: 22px;
    }
    .create-actions {
      width: 100%;
      justify-content: stretch;
      gap: 7px;
    }
    .create-actions button {
      flex: 1;
      padding-inline: 6px;
      font-size: 12px;
    }
    .notebook {
      padding: 20px;
    }
  }
</style>
