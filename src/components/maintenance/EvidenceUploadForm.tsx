import { useId, useRef, useState, type FormEvent } from 'react';
import { Upload } from 'lucide-react';

import {
  maintenanceErrorMessage,
  uploadWorkOrderEvidence,
  type WorkOrder,
} from '@/api/maintenance';
import { Button } from '@/components/ui/button';

const ALLOWED_EXTENSIONS = ['.png', '.jpg', '.jpeg', '.webp', '.pdf'];
const MAX_FILE_BYTES = 10 * 1024 * 1024;

function fileExtension(name: string) {
  const index = name.lastIndexOf('.');
  return index >= 0 ? name.slice(index).toLowerCase() : '';
}

function validateFiles(files: File[]) {
  if (files.length === 0) return 'Choose at least one evidence file.';
  for (const file of files) {
    if (!ALLOWED_EXTENSIONS.includes(fileExtension(file.name))) {
      return 'Evidence must be PNG, JPEG, WebP, or PDF files.';
    }
    if (file.size === 0) return `The file "${file.name}" is empty.`;
    if (file.size > MAX_FILE_BYTES) {
      return `The file "${file.name}" is larger than the 10 MB limit.`;
    }
  }
  return null;
}

export interface EvidenceUploadFormProps {
  order: WorkOrder;
  onUploaded: (order: WorkOrder, message: string) => void;
}

export function EvidenceUploadForm({ order, onUploaded }: EvidenceUploadFormProps) {
  const inputId = useId();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const validationError = validateFiles(selectedFiles);
    if (validationError) {
      setError(validationError);
      return;
    }
    const form = new FormData();
    selectedFiles.forEach((file) => form.append('files', file));
    setPending(true);
    setError(null);
    try {
      const updated = await uploadWorkOrderEvidence(order.id, form);
      const count = selectedFiles.length;
      setSelectedFiles([]);
      if (fileInputRef.current) fileInputRef.current.value = '';
      onUploaded(
        updated,
        `Uploaded ${count} evidence file${count === 1 ? '' : 's'} to work order #${order.id}.`,
      );
    } catch (uploadError) {
      setError(maintenanceErrorMessage(uploadError));
    } finally {
      setPending(false);
    }
  }

  return (
    <form className="space-y-3" onSubmit={handleSubmit} noValidate>
      <div className="space-y-1.5">
        <label htmlFor={inputId} className="text-sm font-medium text-ink">
          Evidence files
        </label>
        <input
          ref={fileInputRef}
          id={inputId}
          type="file"
          multiple
          accept=".png,.jpg,.jpeg,.webp,.pdf,image/png,image/jpeg,image/webp,application/pdf"
          aria-invalid={Boolean(error)}
          aria-describedby={`${inputId}-hint`}
          className="block w-full cursor-pointer rounded-lg border border-line bg-canvas-raised px-3 py-2 text-sm text-ink-muted file:mr-3 file:rounded-md file:border-0 file:bg-panel-strong file:px-3 file:py-1.5 file:text-xs file:font-medium file:text-ink"
          onChange={(event) =>
            setSelectedFiles(Array.from(event.target.files ?? []))
          }
        />
        <p id={`${inputId}-hint`} className="text-xs text-ink-subtle">
          PNG, JPEG, WebP, or PDF evidence; up to 10 MB per file. Evidence is served
          only through authenticated scoped access.
        </p>
        {error ? (
          <p role="alert" className="text-xs text-danger">
            {error}
          </p>
        ) : null}
      </div>
      <Button type="submit" variant="secondary" size="sm" disabled={pending}>
        <Upload className="size-3.5" aria-hidden="true" />
        {pending ? 'Uploading evidence…' : 'Upload evidence'}
      </Button>
    </form>
  );
}
