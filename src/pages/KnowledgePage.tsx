import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  BookOpen,
  Download,
  FileSearch,
  RefreshCw,
  Search,
  ShieldAlert,
  Trash2,
  Upload,
} from 'lucide-react';

import {
  PROVENANCE_LABELS,
  deleteKnowledgeDocument,
  formatBytes,
  formatTimestamp,
  knowledgeErrorMessage,
  loadKnowledgeOptions,
  loadTypeParts,
  searchKnowledge,
  uploadKnowledgeDocument,
  useCurrentUser,
  useKnowledgeDocuments,
  type KnowledgeDocument,
  type KnowledgeOptions,
  type KnowledgeSearchResponse,
  type PartOption,
} from '@/api/knowledge';
import { RequestState } from '@/components/assets/RequestState';
import { PageHeader } from '@/components/layout/PageHeader';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Input } from '@/components/ui/input';

const MANAGER_ROLES = new Set(['admin', 'plant_admin']);
const DOCUMENT_KINDS = ['manual', 'sop', 'datasheet', 'wiring', 'other'] as const;
const ALLOWED_EXTENSIONS = ['.pdf', '.txt', '.md', '.docx', '.png', '.jpg', '.jpeg'];
const MAX_FILE_BYTES = 25 * 1024 * 1024;
const ACCEPTED_FILES = '.pdf,.txt,.md,.docx,.png,.jpg,.jpeg';
const SELECT_CLASS =
  'flex h-10 w-full rounded-lg border border-line bg-canvas-raised px-3 text-sm text-ink focus-visible:border-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent';

type UploadScope = 'plant' | 'asset' | 'asset_type' | 'part';

const SCOPE_LABELS: Record<UploadScope, string> = {
  plant: 'Plant',
  asset: 'Asset',
  asset_type: 'Asset type',
  part: 'Component (part)',
};

const STATUS_VARIANT: Record<string, 'success' | 'demo' | 'outline'> = {
  ready: 'success',
  pending: 'demo',
  processing: 'demo',
  failed: 'outline',
};

function fileExtension(name: string) {
  const index = name.lastIndexOf('.');
  return index >= 0 ? name.slice(index).toLowerCase() : '';
}

function validateFile(file: File | null): string | null {
  if (!file) return 'Choose a document file to upload.';
  if (!ALLOWED_EXTENSIONS.includes(fileExtension(file.name))) {
    return 'Only PDF, TXT, MD, DOCX, PNG, and JPG files are accepted.';
  }
  if (file.size === 0) return 'Choose a non-empty file.';
  if (file.size > MAX_FILE_BYTES) return 'The file is larger than the 25 MB limit.';
  return null;
}

export default function KnowledgePage() {
  const currentUser = useCurrentUser();
  const documents = useKnowledgeDocuments();

  const [options, setOptions] = useState<KnowledgeOptions | null>(null);
  const [optionsError, setOptionsError] = useState<string | null>(null);
  const [scope, setScope] = useState<UploadScope>('plant');
  const [targetId, setTargetId] = useState('');
  const [parts, setParts] = useState<PartOption[]>([]);
  const [partId, setPartId] = useState('');
  const [title, setTitle] = useState('');
  const [kind, setKind] = useState<(typeof DOCUMENT_KINDS)[number]>('manual');
  const [provenance, setProvenance] = useState<'synthetic' | 'real_public'>('synthetic');
  const [revision, setRevision] = useState('1.0');
  const [file, setFile] = useState<File | null>(null);
  const [fieldErrors, setFieldErrors] = useState<{
    title?: string;
    target?: string;
    part?: string;
    file?: string;
  }>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitNotice, setSubmitNotice] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [searchResult, setSearchResult] = useState<KnowledgeSearchResponse | null>(null);

  const user = currentUser.data;
  const isManager = user ? MANAGER_ROLES.has(user.role) : false;
  const isAdmin = user?.role === 'admin';

  useEffect(() => {
    if (!isManager) return undefined;
    let active = true;
    loadKnowledgeOptions().then(
      (result) => {
        if (active) setOptions(result);
      },
      (error) => {
        if (active) setOptionsError(knowledgeErrorMessage(error));
      },
    );
    return () => {
      active = false;
    };
  }, [isManager]);

  useEffect(() => {
    if (scope !== 'part' || !targetId) return undefined;
    let active = true;
    loadTypeParts(Number(targetId)).then(
      (result) => {
        if (!active) return;
        setParts(result);
        setPartId((current) => current || (result[0] ? String(result[0].id) : ''));
      },
      (error) => {
        if (active) setOptionsError(knowledgeErrorMessage(error));
      },
    );
    return () => {
      active = false;
    };
  }, [scope, targetId]);

  function changeScope(next: UploadScope) {
    setScope(next);
    setTargetId('');
    setPartId('');
    setParts([]);
    setFieldErrors({});
  }

  async function handleUpload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const errors: typeof fieldErrors = {};
    const cleanTitle = title.trim().replace(/\s+/g, ' ');
    if (cleanTitle.length < 2 || cleanTitle.length > 200) {
      errors.title = 'Enter a document title between 2 and 200 characters.';
    }
    if (!targetId) {
      errors.target = `Choose a ${SCOPE_LABELS[scope].toLowerCase()}.`;
    }
    if (scope === 'part' && !partId) {
      errors.part = 'Choose a component for this document.';
    }
    const fileError = validateFile(file);
    if (fileError) errors.file = fileError;
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0 || !file) return;

    const form = new FormData();
    form.append('scope', scope);
    form.append('title', cleanTitle);
    form.append('kind', kind);
    form.append('provenance', provenance);
    form.append('revision', revision.trim() || '1.0');
    if (scope === 'plant') form.append('plant_id', targetId);
    if (scope === 'asset') form.append('asset_id', targetId);
    if (scope === 'asset_type') form.append('asset_type_id', targetId);
    if (scope === 'part') {
      form.append('asset_type_id', targetId);
      form.append('type_part_id', partId);
    }
    form.append('file', file);

    setPending(true);
    setSubmitError(null);
    setSubmitNotice(null);
    try {
      const created = await uploadKnowledgeDocument(form);
      setSubmitNotice(`Uploaded "${created.title}". Ingestion status: ${created.status}.`);
      setTitle('');
      setFile(null);
      setRevision('1.0');
      setFieldErrors({});
      if (fileInputRef.current) fileInputRef.current.value = '';
      documents.retry();
    } catch (error) {
      setSubmitError(knowledgeErrorMessage(error));
    } finally {
      setPending(false);
    }
  }

  async function handleDelete(document: KnowledgeDocument) {
    setDeletingId(document.id);
    setActionError(null);
    try {
      await deleteKnowledgeDocument(document.id);
      documents.retry();
    } catch (error) {
      setActionError(knowledgeErrorMessage(error));
    } finally {
      setDeletingId(null);
    }
  }

  async function handleSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const cleanQuery = query.trim();
    if (!cleanQuery) {
      setSearchError('Enter keywords or a question to search approved documents.');
      setSearchResult(null);
      return;
    }
    setSearching(true);
    setSearchError(null);
    try {
      const result = await searchKnowledge(cleanQuery);
      setSearchResult(result);
    } catch (error) {
      setSearchError(knowledgeErrorMessage(error));
      setSearchResult(null);
    } finally {
      setSearching(false);
    }
  }

  const docs = documents.data?.items ?? [];
  const loadingCurrentUser = !user && !currentUser.error;
  const loadingDocuments = !documents.data && !documents.error;
  const fatalError =
    (!user && currentUser.error) || (!documents.data && documents.error);

  const targetOptions = (() => {
    if (!options) return [];
    if (scope === 'plant') {
      return options.plants.map((plant) => [String(plant.id), `${plant.name} (${plant.code})`] as const);
    }
    if (scope === 'asset') {
      return options.assets.map((asset) => [String(asset.id), `${asset.name} (${asset.tag})`] as const);
    }
    return options.types.map((type) => [String(type.id), `${type.name} (${type.code})`] as const);
  })();

  return (
    <div className="mx-auto w-full max-w-6xl space-y-6">
      <PageHeader
        eyebrow="Knowledge"
        title="Knowledge Hub"
        description="Upload PDF, TXT, and Markdown manuals/SOPs, inspect ingestion status, and search approved evidence with citations."
        actions={<Badge variant="demo">Local demo knowledge</Badge>}
      />

      <div
        role="note"
        aria-label="Knowledge Hub honesty label"
        className="flex items-start gap-3 rounded-xl border border-warning/25 bg-warning/5 px-4 py-3 text-sm text-warning"
      >
        <ShieldAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
        <p>
          Only approved and ready documents are searchable. DOCX and image uploads are
          accepted for compatibility but fail extraction with a clear status. Synthetic
          documents stay labelled as synthetic demo content.
        </p>
      </div>

      {loadingCurrentUser || loadingDocuments ? (
        <RequestState error={undefined} retry={() => {
          currentUser.retry();
          documents.retry();
        }} />
      ) : fatalError ? (
        <RequestState
          error={currentUser.error ?? documents.error}
          retry={() => {
            currentUser.retry();
            documents.retry();
          }}
        />
      ) : (
        <>
          <section aria-label="Search approved knowledge">
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Search className="size-4 text-accent" aria-hidden="true" />
                  Search approved knowledge
                </CardTitle>
                <CardDescription>
                  Hybrid local search over ready, approved chunks. Results cite stored
                  chunk IDs and verbatim excerpts.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <form className="flex flex-col flex-wrap gap-3 sm:flex-row" onSubmit={handleSearch}>
                  <label className="min-w-0 flex-1 space-y-1.5">
                    <span className="sr-only">Search knowledge</span>
                    <Input
                      aria-label="Search knowledge"
                      placeholder="e.g. bearing maintenance interval"
                      value={query}
                      maxLength={500}
                      onChange={(event) => setQuery(event.target.value)}
                    />
                  </label>
                  <Button type="submit" disabled={searching}>
                    <FileSearch className="size-4" aria-hidden="true" />
                    {searching ? 'Searching…' : 'Search'}
                  </Button>
                </form>
                {searchError && (
                  <p role="alert" className="text-sm text-danger">
                    {searchError}
                  </p>
                )}
                {searchResult && (
                  <div className="space-y-3">
                    <p role="status" className="text-sm text-ink-muted">
                      {searchResult.total === 0
                        ? 'No approved evidence matched that query.'
                        : `${searchResult.total} cited excerpt${searchResult.total === 1 ? '' : 's'} found.`}
                    </p>
                    {searchResult.results.map((citation, index) => (
                      <article
                        key={citation.chunk_id}
                        aria-label={`Search result ${index + 1}`}
                        className="space-y-2 rounded-lg border border-line bg-panel px-4 py-3"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p className="text-sm font-medium text-ink">
                            [{index + 1}] {citation.document_title}
                          </p>
                          <div className="flex flex-wrap items-center gap-2">
                            <Badge variant="outline">{citation.scope}</Badge>
                            <Badge variant="outline">
                              {PROVENANCE_LABELS[citation.provenance]}
                            </Badge>
                          </div>
                        </div>
                        <p className="text-xs text-ink-subtle">
                          {citation.section ? `${citation.section} · ` : ''}
                          {citation.page ? `Page ${citation.page} · ` : ''}
                          Chunk #{citation.chunk_id} · Rev {citation.revision}
                        </p>
                        <p className="wrap-anywhere text-sm leading-relaxed text-ink-muted">
                          {citation.excerpt}
                        </p>
                      </article>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          </section>

          <div className="grid gap-4 xl:grid-cols-[minmax(0,0.85fr)_minmax(0,1.4fr)]">
            <section aria-label="Upload document">
              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2">
                    <Upload className="size-4 text-accent" aria-hidden="true" />
                    Upload document
                  </CardTitle>
                  <CardDescription>
                    PDF, TXT, or Markdown for extraction; up to 25 MB. Uploads require
                    an Admin or Plant Admin role.
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  {!isManager ? (
                    <div role="note" className="space-y-2 text-sm text-ink-muted">
                      <p className="font-medium text-ink">View and search only</p>
                      <p>
                        Uploading or removing documents requires the Admin or Plant
                        Admin role. You can still search approved documents and inspect
                        ingestion status.
                      </p>
                    </div>
                  ) : !options ? (
                    <RequestState error={optionsError ? new Error(optionsError) : undefined} retry={() => {
                      setOptionsError(null);
                      loadKnowledgeOptions().then(setOptions, (error) => setOptionsError(knowledgeErrorMessage(error)));
                    }} />
                  ) : (
                    <form className="space-y-4" onSubmit={handleUpload} noValidate>
                      <div className="space-y-1.5">
                        <label htmlFor="knowledge-scope" className="text-sm font-medium text-ink">
                          Scope
                        </label>
                        <select
                          id="knowledge-scope"
                          className={SELECT_CLASS}
                          value={scope}
                          onChange={(event) => changeScope(event.target.value as UploadScope)}
                        >
                          <option value="plant">Plant</option>
                          <option value="asset">Asset</option>
                          {isAdmin && <option value="asset_type">Asset type</option>}
                          {isAdmin && <option value="part">Component (part)</option>}
                        </select>
                      </div>

                      <div className="space-y-1.5">
                        <label htmlFor="knowledge-target" className="text-sm font-medium text-ink">
                          {scope === 'asset' ? 'Target asset' : scope === 'plant' ? 'Target plant' : 'Target asset type'}
                        </label>
                        <select
                          id="knowledge-target"
                          className={SELECT_CLASS}
                          value={targetId}
                          aria-invalid={Boolean(fieldErrors.target)}
                          aria-describedby={fieldErrors.target ? 'knowledge-target-error' : undefined}
                          onChange={(event) => {
                            setTargetId(event.target.value);
                            setPartId('');
                          }}
                        >
                          <option value="">Select…</option>
                          {targetOptions.map(([value, label]) => (
                            <option key={value} value={value}>
                              {label}
                            </option>
                          ))}
                        </select>
                        {fieldErrors.target && (
                          <p id="knowledge-target-error" role="alert" className="text-xs text-danger">
                            {fieldErrors.target}
                          </p>
                        )}
                      </div>

                      {scope === 'part' && (
                        <div className="space-y-1.5">
                          <label htmlFor="knowledge-part" className="text-sm font-medium text-ink">
                            Component
                          </label>
                          <select
                            id="knowledge-part"
                            className={SELECT_CLASS}
                            value={partId}
                            aria-invalid={Boolean(fieldErrors.part)}
                            onChange={(event) => setPartId(event.target.value)}
                          >
                            <option value="">Select…</option>
                            {parts.map((part) => (
                              <option key={part.id} value={part.id}>
                                {part.label} ({part.component_id})
                              </option>
                            ))}
                          </select>
                          {fieldErrors.part && (
                            <p role="alert" className="text-xs text-danger">
                              {fieldErrors.part}
                            </p>
                          )}
                        </div>
                      )}

                      <div className="space-y-1.5">
                        <label htmlFor="knowledge-title" className="text-sm font-medium text-ink">
                          Title
                        </label>
                        <Input
                          id="knowledge-title"
                          value={title}
                          maxLength={200}
                          placeholder="e.g. Pump bearing maintenance SOP"
                          aria-invalid={Boolean(fieldErrors.title)}
                          aria-describedby={fieldErrors.title ? 'knowledge-title-error' : undefined}
                          onChange={(event) => setTitle(event.target.value)}
                        />
                        {fieldErrors.title && (
                          <p id="knowledge-title-error" role="alert" className="text-xs text-danger">
                            {fieldErrors.title}
                          </p>
                        )}
                      </div>

                      <div className="grid gap-3 sm:grid-cols-2">
                        <div className="space-y-1.5">
                          <label htmlFor="knowledge-kind" className="text-sm font-medium text-ink">
                            Kind
                          </label>
                          <select
                            id="knowledge-kind"
                            className={SELECT_CLASS}
                            value={kind}
                            onChange={(event) => setKind(event.target.value as typeof kind)}
                          >
                            {DOCUMENT_KINDS.map((value) => (
                              <option key={value} value={value}>
                                {value}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div className="space-y-1.5">
                          <label htmlFor="knowledge-provenance" className="text-sm font-medium text-ink">
                            Provenance
                          </label>
                          <select
                            id="knowledge-provenance"
                            className={SELECT_CLASS}
                            value={provenance}
                            onChange={(event) => setProvenance(event.target.value as typeof provenance)}
                          >
                            <option value="synthetic">Synthetic demo document</option>
                            <option value="real_public">Public source document</option>
                          </select>
                        </div>
                      </div>

                      <div className="space-y-1.5">
                        <label htmlFor="knowledge-revision" className="text-sm font-medium text-ink">
                          Revision
                        </label>
                        <Input
                          id="knowledge-revision"
                          value={revision}
                          maxLength={32}
                          onChange={(event) => setRevision(event.target.value)}
                        />
                      </div>

                      <div className="space-y-1.5">
                        <label htmlFor="knowledge-file" className="text-sm font-medium text-ink">
                          File
                        </label>
                        <input
                          ref={fileInputRef}
                          id="knowledge-file"
                          type="file"
                          accept={ACCEPTED_FILES}
                          aria-invalid={Boolean(fieldErrors.file)}
                          aria-describedby={fieldErrors.file ? 'knowledge-file-error' : 'knowledge-file-hint'}
                          className="block w-full cursor-pointer rounded-lg border border-line bg-canvas-raised px-3 py-2 text-sm text-ink-muted file:mr-3 file:rounded-md file:border-0 file:bg-panel-strong file:px-3 file:py-1.5 file:text-xs file:font-medium file:text-ink"
                          onChange={(event) => setFile(event.target.files?.[0] ?? null)}
                        />
                        <p id="knowledge-file-hint" className="text-xs text-ink-subtle">
                          PDF, TXT, and Markdown are extracted locally. DOCX/images
                          upload but report a failed extraction status.
                        </p>
                        {fieldErrors.file && (
                          <p id="knowledge-file-error" role="alert" className="text-xs text-danger">
                            {fieldErrors.file}
                          </p>
                        )}
                      </div>

                      {submitError && (
                        <p role="alert" className="text-sm text-danger">
                          {submitError}
                        </p>
                      )}
                      {submitNotice && (
                        <p role="status" className="text-sm text-success">
                          {submitNotice}
                        </p>
                      )}

                      <Button type="submit" disabled={pending}>
                        {pending ? 'Uploading…' : 'Upload document'}
                      </Button>
                    </form>
                  )}
                </CardContent>
              </Card>
            </section>

            <section aria-label="Document list">
              <Card>
                <CardHeader>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <CardTitle className="flex items-center gap-2">
                        <BookOpen className="size-4 text-accent" aria-hidden="true" />
                        Documents
                      </CardTitle>
                      <CardDescription>
                        Scoped documents with ingestion and approval status.
                      </CardDescription>
                    </div>
                    <Button variant="secondary" size="sm" onClick={() => documents.retry()}>
                      <RefreshCw className="size-3.5" aria-hidden="true" />
                      Refresh
                    </Button>
                  </div>
                </CardHeader>
                <CardContent className="space-y-3">
                  {actionError && (
                    <p role="alert" className="text-sm text-danger">
                      {actionError}
                    </p>
                  )}
                  {docs.length === 0 ? (
                    <p className="text-sm text-ink-muted" role="status">
                      No documents are visible in your scope yet.
                      {isManager ? ' Upload a manual or SOP to get started.' : ''}
                    </p>
                  ) : (
                    <ul className="space-y-3">
                      {docs.map((document) => (
                        <li
                          key={document.id}
                          aria-label={`Document ${document.title}`}
                          className="space-y-2 rounded-lg border border-line bg-panel px-4 py-3"
                        >
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <div className="min-w-0">
                              <p className="wrap-anywhere text-sm font-medium text-ink">
                                {document.title}
                              </p>
                              <p className="wrap-anywhere text-xs text-ink-subtle">
                                {document.file_name} · {document.kind} · rev{' '}
                                {document.revision} · {formatBytes(document.size_bytes)}
                              </p>
                            </div>
                            <div className="flex flex-wrap items-center gap-2">
                              <Badge variant={STATUS_VARIANT[document.status] ?? 'outline'}>
                                {document.status}
                              </Badge>
                              <Badge variant="outline">{document.scope}</Badge>
                              <Badge variant="outline">
                                {PROVENANCE_LABELS[document.provenance]}
                              </Badge>
                            </div>
                          </div>
                          {document.status === 'failed' && document.error_message && (
                            <p role="alert" className="text-xs text-danger">
                              {document.error_message}
                            </p>
                          )}
                          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-ink-subtle">
                            <span>
                              {document.part_label ? `${document.part_label} · ` : ''}
                              {document.uploaded_by_name ?? 'System'} ·{' '}
                              {formatTimestamp(document.uploaded_at)}
                            </span>
                            <div className="flex items-center gap-2">
                              <a
                                className="inline-flex items-center gap-1 text-accent hover:underline"
                                href={`/api/v1/documents/${document.id}/download`}
                              >
                                <Download className="size-3.5" aria-hidden="true" />
                                Download
                              </a>
                              {isManager && (
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  disabled={deletingId === document.id}
                                  aria-label={`Delete ${document.title}`}
                                  onClick={() => handleDelete(document)}
                                >
                                  <Trash2 className="size-3.5" aria-hidden="true" />
                                  {deletingId === document.id ? 'Removing…' : 'Remove'}
                                </Button>
                              )}
                            </div>
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </CardContent>
              </Card>
            </section>
          </div>
        </>
      )}
    </div>
  );
}
