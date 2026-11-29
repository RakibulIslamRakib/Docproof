'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { KeyRound, Trash2, X } from 'lucide-react';
import type { LlmProviderType, LlmSettingsDto } from '@docproof/shared';
import {
  clearLlmApiKey,
  fetchLlmSettings,
  testLlmConnection,
  updateLlmSettings,
} from '../lib/api';

const DEFAULT_MODELS: Record<LlmProviderType, string> = {
  gemini: 'gemini-3.5-flash',
  openai: 'gpt-4o-mini',
  anthropic: 'claude-3-5-haiku-latest',
};

export function LlmSettingsModal({ onClose }: { onClose: () => void }) {
  const [settings, setSettings] = useState<LlmSettingsDto | null>(null);
  const [provider, setProvider] = useState<LlmProviderType>('gemini');
  const [model, setModel] = useState('gemini-3.5-flash');
  const [baseUrl, setBaseUrl] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);

  useEffect(() => {
    fetchLlmSettings()
      .then((data) => {
        setSettings(data);
        setProvider(data.provider);
        setModel(data.model);
        setBaseUrl(data.baseUrl ?? '');
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : 'Failed to load settings');
      })
      .finally(() => setLoading(false));
  }, []);

  function handleProviderChange(next: LlmProviderType) {
    setProvider(next);
    setModel(DEFAULT_MODELS[next]);
    setBaseUrl('');
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setSavedMsg(null);
    try {
      const updated = await updateLlmSettings({
        provider,
        model: model.trim(),
        baseUrl: baseUrl.trim() || null,
        apiKey: apiKey.trim() || undefined,
      });
      setSettings(updated);
      setApiKey('');
      setSavedMsg(
        updated.source === 'database'
          ? 'Saved and encrypted in Postgres.'
          : 'Settings saved.',
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save settings');
    } finally {
      setSaving(false);
    }
  }

  async function handleClearKey() {
    setSaving(true);
    setError(null);
    setSavedMsg(null);
    try {
      const updated = await clearLlmApiKey();
      setSettings(updated);
      setSavedMsg('Stored API key cleared.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to clear API key');
    } finally {
      setSaving(false);
    }
  }

  async function handleTestConnection() {
    setTesting(true);
    setError(null);
    setSavedMsg(null);
    try {
      const res = await testLlmConnection();
      if (res.ok) {
        setSavedMsg(`Connected to ${res.provider} (${res.model}) in ${res.latencyMs}ms.`);
      } else {
        setError(res.error || 'Connection test failed');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Connection test failed');
    } finally {
      setTesting(false);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="LLM Provider Settings"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
    >
      <div className="w-full max-w-md rounded-xl bg-white p-6 shadow-xl">
        <div className="mb-4 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <KeyRound className="h-5 w-5 text-indigo-600" />
            <h2 className="text-lg font-semibold text-slate-900">
              LLM Provider Settings
            </h2>
          </div>
          <button
            type="button"
            aria-label="Close settings modal"
            onClick={onClose}
            className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {loading ? (
          <p className="py-6 text-center text-sm text-slate-500">Loading...</p>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="mb-1 block text-sm font-medium text-slate-700">
                Provider
              </label>
              <select
                value={provider}
                onChange={(e) =>
                  handleProviderChange(e.target.value as LlmProviderType)
                }
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-slate-900 focus:outline-none"
              >
                <option value="gemini">Google Gemini</option>
                <option value="openai">OpenAI (or Compatible)</option>
                <option value="anthropic">Anthropic</option>
              </select>
            </div>

            <div>
              <label className="mb-1 block text-sm font-medium text-slate-700">
                Model
              </label>
              <input
                type="text"
                value={model}
                onChange={(e) => setModel(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-slate-900 focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-sm font-medium text-slate-700">
                API Key (AES-256-GCM Encrypted at Rest)
              </label>
              <input
                type="password"
                autoComplete="new-password"
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                placeholder={
                  settings?.hasApiKey
                    ? `Configured (${settings.maskedApiKey}) — leave blank to keep`
                    : 'Paste API key'
                }
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-slate-900 focus:outline-none"
              />
              {settings?.hasApiKey && (
                <div className="mt-1.5 flex items-center justify-between text-xs text-slate-500">
                  <span>
                    Active key: <span className="font-mono">{settings.maskedApiKey}</span> ({settings.source})
                  </span>
                  {settings.source === 'database' && (
                    <button
                      type="button"
                      onClick={() => void handleClearKey()}
                      className="inline-flex items-center gap-1 text-red-600 hover:underline"
                    >
                      <Trash2 className="h-3 w-3" />
                      Clear key
                    </button>
                  )}
                </div>
              )}
            </div>

            <div>
              <label className="mb-1 block text-sm font-medium text-slate-700">
                Custom Base URL (optional)
              </label>
              <input
                type="url"
                value={baseUrl}
                onChange={(e) => setBaseUrl(e.target.value)}
                placeholder="https://api.openai.com/v1"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-slate-900 focus:outline-none"
              />
            </div>

            {error && (
              <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
                {error}
              </p>
            )}
            {savedMsg && (
              <p className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-700">
                {savedMsg}
              </p>
            )}

            <div className="flex items-center justify-between gap-2 pt-2">
              <button
                type="button"
                onClick={() => void handleTestConnection()}
                disabled={testing || saving || !settings?.hasApiKey}
                className="rounded-lg border border-indigo-300 bg-indigo-50 px-3 py-2 text-xs font-medium text-indigo-700 hover:bg-indigo-100 disabled:opacity-50"
              >
                {testing ? 'Testing...' : 'Test Key'}
              </button>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  Close
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50"
                >
                  {saving ? 'Saving...' : 'Save Settings'}
                </button>
              </div>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
