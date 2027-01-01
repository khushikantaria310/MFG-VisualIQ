import { useRef, useState, type FormEvent } from 'react';
import {
  CheckCircle2,
  Circle,
  Copy,
  Download,
  RefreshCw,
  ShieldAlert,
  Upload,
} from 'lucide-react';

import {
  createAssetJob,
  studioErrorMessage,
  useAssetJobs,
  useCurrentUser,
  type AssetJob,
} from '@/api/studio';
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
const ALLOWED_EXTENSIONS = ['.png', '.jpg', '.jpeg', '.webp'];
const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const ACCEPTED_IMAGE_TYPES = 'image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp';

function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatTimestamp(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
}

function fileExtension(name: string) {
  const index = name.lastIndexOf('.');
  return index >= 0 ? name.slice(index).toLowerCase() : '';
}

function validateFile(file: File | null) {
  if (!file) return 'Choose a reference image to upload.';
  if (!ALLOWED_EXTENSIONS.includes(fileExtension(file.name))) {
    return 'Only PNG, JPEG, and WebP images are accepted.';
  }
  if (file.size === 0) return 'Choose a non-empty image file.';
  if (file.size > MAX_IMAGE_BYTES) return 'The image is larger than the 10 MB limit.';
  return null;
}

export default function StudioPage() {
  const currentUser = useCurrentUser();
  const jobs = useAssetJobs();

  const [name, setName] = useState('');
  const [notes, setNotes] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [fieldErrors, setFieldErrors] = useState<{ name?: string; file?: string }>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitNotice, setSubmitNotice] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [selectedJobId, setSelectedJobId] = useState<string | null>(null);
  const [newJob, setNewJob] = useState<AssetJob | null>(null);
  const [packageFeedback, setPackageFeedback] = useState<{
    kind: 'status' | 'alert';
    message: string;
  } | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const items = jobs.data?.items ?? [];
  const selectedJob =
    items.find((job) => job.id === selectedJobId) ??
    (newJob && newJob.id === selectedJobId ? newJob : null) ??
    items[0] ??
    newJob;

  const noDataAndError =
    currentUser.data === undefined &&
    jobs.data === undefined &&
    (currentUser.error !== undefined || jobs.error !== undefined);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const cleanName = name.trim().replace(/\s+/g, ' ');
    const errors: { name?: string; file?: string } = {};
    if (cleanName.length < 2 || cleanName.length > 120) {
      errors.name = 'Enter an asset or reference name between 2 and 120 characters.';
    }
    const fileError = validateFile(file);
    if (fileError) errors.file = fileError;
    if (notes.trim().length > 1000) {
      errors.file = errors.file ?? 'Notes must be 1000 characters or fewer.';
    }
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0 || !file) {
      return;
    }

    const form = new FormData();
    form.append('name', cleanName);
    if (notes.trim()) form.append('notes', notes.trim());
    form.append('file', file);

    setPending(true);
    setSubmitError(null);
    setSubmitNotice(null);
    setPackageFeedback(null);
    try {
      const job = await createAssetJob(form);
      setNewJob(job);
      setSelectedJobId(job.id);
      setSubmitNotice(`Created simulated intake job ${job.id.slice(0, 8)}.`);
      setName('');
      setNotes('');
      setFile(null);
      setFieldErrors({});
      if (fileInputRef.current) fileInputRef.current.value = '';
      jobs.retry();
    } catch (error) {
      setSubmitError(studioErrorMessage(error));
    } finally {
      setPending(false);
    }
  }

  async function copyTaskPackage(job: AssetJob) {
    try {
      if (!navigator.clipboard?.writeText) {
        throw new Error('Clipboard unavailable');
      }
      await navigator.clipboard.writeText(job.task_package.content);
      setPackageFeedback({ kind: 'status', message: 'Task package copied to clipboard.' });
    } catch {
      setPackageFeedback({
        kind: 'alert',
        message: 'Copy failed. Select the package text and copy it manually.',
      });
    }
  }

  function downloadTaskPackage(job: AssetJob) {
    try {
      if (typeof URL.createObjectURL !== 'function') {
        throw new Error('Download unavailable');
      }
      const blob = new Blob([job.task_package.content], {
        type: job.task_package.media_type,
      });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = job.task_package.filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      setPackageFeedback({
        kind: 'status',
        message: `Download started for ${job.task_package.filename}.`,
      });
    } catch {
      setPackageFeedback({
        kind: 'alert',
        message: 'Download failed in this browser. Copy the task package text instead.',
      });
    }
  }

  function selectJob(jobId: string) {
    setSelectedJobId(jobId);
    setPackageFeedback(null);
  }

  return (
    <div className="mx-auto w-full max-w-6xl space-y-6">
      <PageHeader
        eyebrow="Visual asset intake"
        title="Asset Studio"
        description="Upload a reference image to create a simulated intake job and a copyable task package."
        actions={<Badge variant="demo">Simulated intake</Badge>}
      />

      <div
        role="note"
        aria-label="Asset Studio safety boundary"
        className="flex items-start gap-3 rounded-xl border border-warning/25 bg-warning/5 px-4 py-3 text-sm text-warning"
      >
        <ShieldAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
        <p>
          Simulated image-to-3D lifecycle only. No scripts are executed and no
          engineering CAD is generated. Reference images are validated and stored
          outside the public frontend bundle.
        </p>
      </div>

      {noDataAndError ? (
        <RequestState
          error={currentUser.error ?? jobs.error}
          retry={() => {
            currentUser.retry();
            jobs.retry();
          }}
        />
      ) : (
        <div className="grid gap-4 xl:grid-cols-[minmax(0,0.9fr)_minmax(0,1.4fr)]">
          <div className="space-y-4">
            <section aria-label="Image intake">
              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2">
                    <Upload className="size-4 text-accent" aria-hidden="true" />
                    Intake reference image
                  </CardTitle>
                  <CardDescription>
                    PNG, JPEG, or WebP up to 10 MB. Upload requires an Admin or
                    Plant Admin role.
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  {!currentUser.data ? (
                    <RequestState error={currentUser.error} retry={currentUser.retry} />
                  ) : !MANAGER_ROLES.has(currentUser.data.role) ? (
                    <div role="note" className="space-y-2 text-sm text-ink-muted">
                      <p className="font-medium text-ink">View only</p>
                      <p>
                        Uploading reference images requires the Admin or Plant Admin
                        role. You can still inspect existing intake jobs and their
                        task packages.
                      </p>
                    </div>
                  ) : (
                    <form className="space-y-4" onSubmit={handleSubmit} noValidate>
                      <div className="space-y-1.5">
                        <label
                          htmlFor="studio-asset-name"
                          className="text-sm font-medium text-ink"
                        >
                          Asset or reference name
                        </label>
                        <Input
                          id="studio-asset-name"
                          name="name"
                          value={name}
                          maxLength={120}
                          placeholder="e.g. Cooling water pump — front view"
                          aria-invalid={Boolean(fieldErrors.name)}
                          aria-describedby={fieldErrors.name ? 'studio-name-error' : undefined}
                          onChange={(event) => setName(event.target.value)}
                        />
                        {fieldErrors.name ? (
                          <p id="studio-name-error" role="alert" className="text-xs text-danger">
                            {fieldErrors.name}
                          </p>
                        ) : null}
                      </div>

                      <div className="space-y-1.5">
                        <label
                          htmlFor="studio-reference-image"
                          className="text-sm font-medium text-ink"
                        >
                          Reference image
                        </label>
                        <input
                          ref={fileInputRef}
                          id="studio-reference-image"
                          name="file"
                          type="file"
                          accept={ACCEPTED_IMAGE_TYPES}
                          aria-invalid={Boolean(fieldErrors.file)}
                          aria-describedby={fieldErrors.file ? 'studio-file-error' : 'studio-file-hint'}
                          className="block w-full cursor-pointer rounded-lg border border-line bg-canvas-raised px-3 py-2 text-sm text-ink-muted file:mr-3 file:rounded-md file:border-0 file:bg-panel-strong file:px-3 file:py-1.5 file:text-xs file:font-medium file:text-ink"
                          onChange={(event) => setFile(event.target.files?.[0] ?? null)}
                        />
                        <p id="studio-file-hint" className="text-xs text-ink-subtle">
                          The original filename is kept for reference only; storage uses a
                          generated server-side name.
                        </p>
                        {fieldErrors.file ? (
                          <p id="studio-file-error" role="alert" className="text-xs text-danger">
                            {fieldErrors.file}
                          </p>
                        ) : null}
                      </div>

                      <div className="space-y-1.5">
                        <label
                          htmlFor="studio-notes"
                          className="text-sm font-medium text-ink"
                        >
                          Notes <span className="font-normal text-ink-subtle">(optional)</span>
                        </label>
                        <textarea
                          id="studio-notes"
                          name="notes"
                          rows={3}
                          maxLength={1000}
                          value={notes}
                          placeholder="View angle, intended use, or context for follow-up"
                          className="flex w-full rounded-lg border border-line bg-canvas-raised px-3 py-2 text-sm text-ink placeholder:text-ink-subtle transition-colors focus-visible:border-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                          onChange={(event) => setNotes(event.target.value)}
                        />
                      </div>

                      {submitError ? (
                        <p role="alert" className="text-sm text-danger">
                          {submitError}
                        </p>
                      ) : null}
                      {submitNotice ? (
                        <p role="status" className="text-sm text-success">
                          {submitNotice}
                        </p>
                      ) : null}

                      <div className="flex flex-wrap items-center gap-3">
                        <Button type="submit" disabled={pending}>
                          {pending ? 'Validating and persisting…' : 'Create intake job'}
                        </Button>
                        <span className="text-xs text-ink-subtle">
                          Explicit no-script execution: uploaded content is never run.
                        </span>
                      </div>
                    </form>
                  )}
                </CardContent>
              </Card>
            </section>

            <section aria-label="Recent intake jobs">
              <Card>
                <CardHeader>
                  <div className="flex items-center justify-between gap-2">
                    <CardTitle>Recent intake jobs</CardTitle>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => jobs.retry()}
                      aria-label="Refresh intake jobs"
                    >
                      <RefreshCw className="size-3.5" aria-hidden="true" />
                    </Button>
                  </div>
                  <CardDescription>
                    Persisted simulated jobs visible in your plant or organization scope.
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  {!jobs.data ? (
                    <RequestState error={jobs.error} retry={jobs.retry} />
                  ) : items.length === 0 ? (
                    <p className="text-sm text-ink-muted">
                      {newJob ? 'Showing the job created in this session.' : 'No image intake jobs yet.'}
                    </p>
                  ) : (
                    <ul className="space-y-2">
                      {items.map((job) => {
                        const active = selectedJob?.id === job.id;
                        return (
                          <li key={job.id}>
                            <button
                              type="button"
                              onClick={() => selectJob(job.id)}
                              aria-pressed={active}
                              className={`w-full rounded-lg border px-3 py-2.5 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
                                active
                                  ? 'border-accent/40 bg-accent/10'
                                  : 'border-line bg-canvas-raised/50 hover:border-line-strong hover:bg-panel-strong'
                              }`}
                            >
                              <span className="block truncate text-sm font-medium text-ink">
                                {job.name}
                              </span>
                              <span className="mt-1 flex flex-wrap items-center gap-2 text-xs text-ink-subtle">
                                <span>{formatTimestamp(job.created_at)}</span>
                                <span aria-hidden="true">·</span>
                                <span>{job.original_filename}</span>
                                <Badge variant="demo">Simulated</Badge>
                              </span>
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </CardContent>
              </Card>
            </section>
          </div>

          <section aria-label="Selected intake job">
            <Card className="h-full">
              {selectedJob ? (
                <>
                  <CardHeader>
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0">
                        <CardTitle className="wrap-anywhere">{selectedJob.name}</CardTitle>
                        <CardDescription>
                          Job <span className="font-mono">{selectedJob.id}</span>
                        </CardDescription>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge variant="success">
                          {selectedJob.status === 'ready'
                            ? 'Ready — task package available'
                            : selectedJob.status}
                        </Badge>
                        <Badge variant="demo">No script execution</Badge>
                      </div>
                    </div>
                  </CardHeader>
                  <CardContent className="space-y-6">
                    <dl className="grid gap-3 text-sm sm:grid-cols-2">
                      <div>
                        <dt className="text-xs text-ink-subtle">Reference image</dt>
                        <dd className="mt-0.5 text-ink wrap-anywhere">
                          {selectedJob.original_filename}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-xs text-ink-subtle">Validated type and size</dt>
                        <dd className="mt-0.5 text-ink">
                          {selectedJob.content_type} · {formatBytes(selectedJob.size_bytes)}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-xs text-ink-subtle">Created</dt>
                        <dd className="mt-0.5 text-ink">
                          <time dateTime={selectedJob.created_at}>
                            {formatTimestamp(selectedJob.created_at)}
                          </time>
                          {' · '}
                          {selectedJob.created_by_name}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-xs text-ink-subtle">Plant scope</dt>
                        <dd className="mt-0.5 text-ink">
                          {selectedJob.plant_id === null
                            ? 'Organization-wide'
                            : `Plant #${selectedJob.plant_id}`}
                        </dd>
                      </div>
                    </dl>

                    <section aria-label="Intake lifecycle" className="space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h3 className="text-sm font-semibold text-ink">Lifecycle status</h3>
                        <span className="text-xs text-ink-subtle">
                          Simulated workflow — no CAD generation
                        </span>
                      </div>
                      <ol className="space-y-3">
                        {selectedJob.lifecycle.map((stage) => {
                          const complete = stage.status === 'complete';
                          return (
                            <li key={stage.key} className="flex items-start gap-3">
                              {complete ? (
                                <CheckCircle2
                                  className="mt-0.5 size-4 shrink-0 text-success"
                                  aria-hidden="true"
                                />
                              ) : (
                                <Circle
                                  className="mt-0.5 size-4 shrink-0 text-ink-subtle"
                                  aria-hidden="true"
                                />
                              )}
                              <div className="min-w-0 flex-1">
                                <div className="flex flex-wrap items-center gap-2">
                                  <p className="text-sm font-medium text-ink">{stage.label}</p>
                                  <Badge variant={complete ? 'success' : 'outline'}>
                                    {complete ? 'Complete' : 'Skipped'}
                                  </Badge>
                                </div>
                                <p className="mt-0.5 text-xs text-ink-muted">{stage.detail}</p>
                              </div>
                            </li>
                          );
                        })}
                      </ol>
                    </section>

                    <section aria-label="Task package" className="space-y-3">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div>
                          <h3 className="text-sm font-semibold text-ink">Task package</h3>
                          <p className="mt-0.5 text-xs text-ink-muted">
                            Copy or download this simulated intake package. It is not
                            engineering CAD and contains no executable scripts.
                          </p>
                        </div>
                        <div className="flex flex-wrap gap-2">
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={() => copyTaskPackage(selectedJob)}
                          >
                            <Copy className="size-3.5" aria-hidden="true" />
                            Copy task package
                          </Button>
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={() => downloadTaskPackage(selectedJob)}
                          >
                            <Download className="size-3.5" aria-hidden="true" />
                            Download task package
                          </Button>
                        </div>
                      </div>
                      {packageFeedback ? (
                        <p
                          role={packageFeedback.kind === 'alert' ? 'alert' : 'status'}
                          className={`text-xs ${
                            packageFeedback.kind === 'alert' ? 'text-danger' : 'text-success'
                          }`}
                        >
                          {packageFeedback.message}
                        </p>
                      ) : null}
                      <pre
                        tabIndex={0}
                        aria-label={`Task package for ${selectedJob.name}`}
                        className="max-h-96 overflow-auto rounded-lg border border-line bg-canvas-raised p-3 font-mono text-xs leading-relaxed whitespace-pre-wrap text-ink-muted focus-visible:outline-2 focus-visible:outline-accent"
                      >
                        {selectedJob.task_package.content}
                      </pre>
                      <p className="font-mono text-[11px] text-ink-subtle">
                        {selectedJob.task_package.filename}
                      </p>
                    </section>
                  </CardContent>
                </>
              ) : (
                <CardContent className="space-y-2 py-10 text-center">
                  <h2 className="text-base font-semibold text-ink">No selected intake job</h2>
                  <p className="text-sm text-ink-muted">
                    Upload a reference image or select an existing job to inspect its
                    lifecycle and task package.
                  </p>
                </CardContent>
              )}
            </Card>
          </section>
        </div>
      )}
    </div>
  );
}
