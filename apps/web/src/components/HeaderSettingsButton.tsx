'use client';

import { useState } from 'react';
import { Settings } from 'lucide-react';
import { LlmSettingsModal } from './LlmSettingsModal';

export function HeaderSettingsButton() {
  const [open, setOpen] = useState(false);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
      >
        <Settings className="h-3.5 w-3.5" />
        LLM Settings
      </button>
      {open && <LlmSettingsModal onClose={() => setOpen(false)} />}
    </>
  );
}
