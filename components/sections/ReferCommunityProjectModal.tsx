'use client'

import { useState, useRef, useCallback } from 'react'
import { useTranslations, useLocale } from 'next-intl'
import { locales, type Locale } from '@/src/i18n/routing'
import { localeLabels } from '@/src/i18n/locale-labels'
import DescriptionField from '@/components/sections/DescriptionField'

interface ReferCommunityProjectModalProps {
  buttonLabel: string
}

type Status =
  'idle' | 'sending_code' | 'awaiting_code' | 'submitting' | 'success' | 'error'

export default function ReferCommunityProjectModal({
  buttonLabel,
}: ReferCommunityProjectModalProps) {
  const t = useTranslations('communityProjects')
  const tc = useTranslations('common')
  const currentLocale = useLocale() as Locale
  const dialogRef = useRef<HTMLDialogElement>(null)
  const openedAtRef = useRef<number>(0)
  const [formData, setFormData] = useState<{
    fields: Record<string, string>
    tags: string[]
  }>({ fields: {}, tags: [] })
  const [formKey, setFormKey] = useState(0)
  const [status, setStatus] = useState<Status>('idle')
  const [verificationCode, setVerificationCode] = useState('')
  const [codeError, setCodeError] = useState('')
  const [tags, setTags] = useState<string[]>([])
  const [tagInput, setTagInput] = useState('')

  const openDialog = useCallback(() => {
    setStatus('idle')
    setVerificationCode('')
    setCodeError('')
    setTags([])
    setTagInput('')
    setFormKey((k) => k + 1)
    openedAtRef.current = Date.now()
    setFormData({ fields: {}, tags: [] })
    dialogRef.current?.showModal()
  }, [])

  const closeDialog = useCallback(() => {
    dialogRef.current?.close()
  }, [])

  async function handleSendCode(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setStatus('sending_code')

    const form = e.currentTarget
    const data = new FormData(form)

    const fields = {
      project_name: data.get('project_name') as string,
      category: data.get('category') as string,
      description: data.get('description') as string,
      project_url: data.get('project_url') as string,
      github_url: data.get('github_url') as string,
      language: data.get('language') as string,
      submitter_name: data.get('submitter_name') as string,
      submitter_email: data.get('submitter_email') as string,
      website: data.get('website') as string,
    }

    setFormData({ fields, tags })

    const payload = {
      ...fields,
      tags,
      elapsed_ms: Date.now() - openedAtRef.current,
    }

    try {
      const res = await fetch('/api/refer-community-project/send-code', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })

      if (res.ok) {
        setStatus('awaiting_code')
        setCodeError('')
      } else {
        setStatus('error')
      }
    } catch {
      setStatus('error')
    }
  }

  async function handleVerifyAndSubmit() {
    setStatus('submitting')
    setCodeError('')

    try {
      const res = await fetch('/api/refer-community-project', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...formData.fields,
          tags: formData.tags,
          verification_code: verificationCode,
          // This form shows the notice about translation.
          translation_notice: true,
          elapsed_ms: Date.now() - openedAtRef.current,
        }),
      })

      if (res.ok) {
        setStatus('success')
      } else {
        const err = await res.json().catch(() => ({}))
        const msg = err.error || ''
        if (msg.includes('expired')) {
          setCodeError(t('codeExpired'))
        } else if (msg.includes('many')) {
          setCodeError(t('tooManyAttempts'))
        } else if (msg.includes('Invalid') || msg.includes('invalid')) {
          setCodeError(t('invalidCode'))
        } else {
          setCodeError(msg || t('errorMessage'))
        }
        setStatus('awaiting_code')
      }
    } catch {
      setCodeError(t('errorMessage'))
      setStatus('awaiting_code')
    }
  }

  async function handleResendCode() {
    setStatus('sending_code')
    setCodeError('')
    setVerificationCode('')

    try {
      const res = await fetch('/api/refer-community-project/send-code', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...formData.fields,
          tags: formData.tags,
          elapsed_ms: Date.now() - openedAtRef.current,
        }),
      })

      if (res.ok) {
        setStatus('awaiting_code')
      } else {
        setStatus('error')
      }
    } catch {
      setStatus('error')
    }
  }

  function handleBackToForm() {
    setStatus('idle')
    setVerificationCode('')
    setCodeError('')
    setTags(formData.tags)
    setTagInput('')
    setFormKey((k) => k + 1)
  }

  const isCodeView = status === 'awaiting_code' || status === 'submitting'

  return (
    <>
      <button
        type="button"
        onClick={openDialog}
        className="cdcf-btn-primary inline-flex items-center gap-2 rounded-lg px-6 py-3"
      >
        <svg
          aria-hidden="true"
          className="h-5 w-5"
          fill="none"
          stroke="currentColor"
          strokeWidth={2}
          viewBox="0 0 24 24"
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M12 4.5v15m7.5-7.5h-15"
          />
        </svg>
        {buttonLabel}
      </button>

      <dialog
        ref={dialogRef}
        className="mx-auto max-h-[85vh] w-full max-w-lg rounded-xl border-0 p-0 shadow-2xl backdrop:bg-black/50 open:flex open:flex-col"
      >
        <div className="flex shrink-0 items-center justify-between border-b bg-cdcf-navy px-6 py-4">
          <h2 className="font-serif text-xl font-bold text-white">
            {t('referTitle')}
          </h2>
          <button
            type="button"
            onClick={closeDialog}
            className="rounded-full p-1 text-white/70 transition-colors hover:bg-white/10 hover:text-white"
            aria-label="Close"
          >
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              width="24"
              height="24"
              stroke="currentColor"
              strokeWidth="2"
              fill="none"
            >
              <path d="M18 6L6 18M6 6l12 12" />
            </svg>
          </button>
        </div>

        <div className="overflow-y-auto p-6">
          {status === 'success' ? (
            <div className="text-center py-8">
              <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-green-100">
                <svg
                  aria-hidden="true"
                  className="h-6 w-6 text-green-600"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={2}
                  viewBox="0 0 24 24"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="M4.5 12.75l6 6 9-13.5"
                  />
                </svg>
              </div>
              <h3 className="text-lg font-semibold text-cdcf-navy">
                {t('successTitle')}
              </h3>
              <p className="mt-2 text-gray-600">{t('successMessage')}</p>
              <button
                type="button"
                onClick={closeDialog}
                className="cdcf-btn-primary mt-6 rounded-lg px-6 py-2"
              >
                OK
              </button>
            </div>
          ) : isCodeView ? (
            <div className="py-4">
              <div className="mb-6 text-center">
                <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-blue-100">
                  <svg
                    aria-hidden="true"
                    className="h-6 w-6 text-blue-600"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth={2}
                    viewBox="0 0 24 24"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      d="M21.75 6.75v10.5a2.25 2.25 0 01-2.25 2.25h-15a2.25 2.25 0 01-2.25-2.25V6.75m19.5 0A2.25 2.25 0 0019.5 4.5h-15a2.25 2.25 0 00-2.25 2.25m19.5 0v.243a2.25 2.25 0 01-1.07 1.916l-7.5 4.615a2.25 2.25 0 01-2.36 0L3.32 8.91a2.25 2.25 0 01-1.07-1.916V6.75"
                    />
                  </svg>
                </div>
                <h3 className="text-lg font-semibold text-cdcf-navy">
                  {t('checkEmailTitle')}
                </h3>
                <p className="mt-2 text-sm text-gray-600">
                  {t('checkEmailMessage', {
                    email: formData.fields.submitter_email,
                  })}
                </p>
              </div>

              {codeError && (
                <div className="mb-4 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">
                  {codeError}
                </div>
              )}

              <div className="mb-4">
                <label
                  htmlFor="cp_verification_code"
                  className="block text-sm font-medium text-gray-700"
                >
                  {t('codeLabel')}
                </label>
                <input
                  type="text"
                  id="cp_verification_code"
                  inputMode="numeric"
                  maxLength={6}
                  autoComplete="one-time-code"
                  value={verificationCode}
                  onChange={(e) =>
                    setVerificationCode(e.target.value.replace(/\D/g, ''))
                  }
                  placeholder={t('codePlaceholder')}
                  className="mt-1 block w-full rounded-md border border-gray-300 px-3 py-2 text-center text-lg tracking-widest focus:border-cdcf-gold focus:ring-1 focus:ring-cdcf-gold focus:outline-none"
                />
                <p className="mt-1 text-xs text-gray-500">{t('codeExpiry')}</p>
              </div>

              <button
                type="button"
                onClick={handleVerifyAndSubmit}
                disabled={
                  status === 'submitting' || verificationCode.length !== 6
                }
                className="cdcf-btn-primary w-full rounded-lg px-6 py-3 text-sm font-medium disabled:opacity-60"
              >
                {status === 'submitting'
                  ? t('submitting')
                  : t('verifyAndSubmit')}
              </button>

              <div className="mt-4 flex justify-between text-sm">
                <button
                  type="button"
                  onClick={handleBackToForm}
                  className="text-gray-500 hover:text-gray-700 underline"
                >
                  {t('backToForm')}
                </button>
                <button
                  type="button"
                  onClick={handleResendCode}
                  className="text-cdcf-navy hover:text-cdcf-gold underline"
                >
                  {t('resendCode')}
                </button>
              </div>
            </div>
          ) : (
            <>
              <p className="mb-6 text-sm text-gray-600">
                {t('referDescription')}
              </p>

              {status === 'error' && (
                <div className="mb-4 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">
                  <strong>{t('errorTitle')}:</strong> {t('errorMessage')}
                </div>
              )}

              <form
                key={formKey}
                onSubmit={(e) => {
                  void handleSendCode(e)
                }}
                className="space-y-4"
              >
                {/* Honeypot — hidden from real users */}
                <div className="absolute -left-[9999px]" aria-hidden="true">
                  <label htmlFor="cp_website">Website</label>
                  <input
                    type="text"
                    id="cp_website"
                    name="website"
                    tabIndex={-1}
                    autoComplete="off"
                  />
                </div>

                <div>
                  <label
                    htmlFor="cp_language"
                    className="block text-sm font-medium text-gray-700"
                  >
                    {tc('submissionLanguage')}{' '}
                    <span className="text-red-500">*</span>
                  </label>
                  <select
                    id="cp_language"
                    name="language"
                    defaultValue={formData.fields.language || currentLocale}
                    className="mt-1 block w-full rounded-md border border-gray-300 px-3 py-2 text-sm focus:border-cdcf-gold focus:ring-1 focus:ring-cdcf-gold focus:outline-none"
                  >
                    {locales.map((loc) => (
                      <option key={loc} value={loc}>
                        {localeLabels[loc]}
                      </option>
                    ))}
                  </select>
                  <p className="mt-1 text-xs text-gray-500">
                    {tc('submissionLanguageHint')}
                  </p>
                </div>

                <div>
                  <label
                    htmlFor="cp_project_name"
                    className="block text-sm font-medium text-gray-700"
                  >
                    {t('fieldProjectName')}{' '}
                    <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    id="cp_project_name"
                    name="project_name"
                    required
                    defaultValue={formData.fields.project_name}
                    placeholder={t('fieldProjectNamePlaceholder')}
                    className="mt-1 block w-full rounded-md border border-gray-300 px-3 py-2 text-sm focus:border-cdcf-gold focus:ring-1 focus:ring-cdcf-gold focus:outline-none"
                  />
                </div>

                <div>
                  <label
                    htmlFor="cp_category"
                    className="block text-sm font-medium text-gray-700"
                  >
                    {t('fieldCategory')}
                  </label>
                  <input
                    type="text"
                    id="cp_category"
                    name="category"
                    list="cp-categories"
                    defaultValue={formData.fields.category}
                    placeholder={t('fieldCategoryPlaceholder')}
                    className="mt-1 block w-full rounded-md border border-gray-300 px-3 py-2 text-sm focus:border-cdcf-gold focus:ring-1 focus:ring-cdcf-gold focus:outline-none"
                  />
                  <datalist id="cp-categories">
                    {[
                      'API',
                      'App',
                      'Web',
                      'AI',
                      'Library',
                      'Data',
                      'Plugin',
                      'DevOps',
                    ].map((cat) => (
                      <option key={cat} value={cat} />
                    ))}
                  </datalist>
                </div>

                <div>
                  <label
                    htmlFor="cp_tags"
                    className="block text-sm font-medium text-gray-700"
                  >
                    {t('fieldTags')}
                  </label>
                  <div className="mt-1 flex flex-wrap items-center gap-1.5 rounded-md border border-gray-300 px-2 py-1.5 focus-within:border-cdcf-gold focus-within:ring-1 focus-within:ring-cdcf-gold">
                    {tags.map((tag) => (
                      <span
                        key={tag}
                        className="inline-flex items-center gap-1 rounded-full bg-gray-100 px-2 py-0.5 text-xs text-gray-700"
                      >
                        {tag}
                        <button
                          type="button"
                          onClick={() =>
                            setTags((prev) => prev.filter((t) => t !== tag))
                          }
                          className="ml-0.5 text-gray-400 hover:text-gray-600"
                        >
                          &times;
                        </button>
                      </span>
                    ))}
                    <input
                      type="text"
                      id="cp_tags"
                      value={tagInput}
                      onChange={(e) => setTagInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (
                          (e.key === 'Enter' || e.key === ',') &&
                          tagInput.trim()
                        ) {
                          e.preventDefault()
                          const newTag = tagInput.trim().replace(/,+$/, '')
                          if (newTag && !tags.includes(newTag)) {
                            setTags((prev) => [...prev, newTag])
                          }
                          setTagInput('')
                        } else if (
                          e.key === 'Backspace' &&
                          !tagInput &&
                          tags.length > 0
                        ) {
                          setTags((prev) => prev.slice(0, -1))
                        }
                      }}
                      placeholder={
                        tags.length === 0 ? t('fieldTagsPlaceholder') : ''
                      }
                      className="min-w-[120px] flex-1 border-0 bg-transparent px-1 py-0.5 text-sm focus:ring-0 focus:outline-none"
                    />
                  </div>
                  <p className="mt-1 text-xs text-gray-500">
                    {t('fieldTagsHint')}
                  </p>
                </div>

                <div>
                  <label
                    htmlFor="cp_description"
                    className="block text-sm font-medium text-gray-700"
                  >
                    {t('fieldDescription')}{' '}
                    <span className="text-red-500">*</span>
                  </label>
                  <DescriptionField
                    key={formKey}
                    id="cp_description"
                    name="description"
                    required
                    rows={3}
                    defaultValue={formData.fields.description}
                    placeholder={t('fieldDescriptionPlaceholder')}
                    className="mt-1 block w-full rounded-md border border-gray-300 px-3 py-2 text-sm focus:border-cdcf-gold focus:ring-1 focus:ring-cdcf-gold focus:outline-none"
                    notice={tc('submissionTranslationNotice')}
                  />
                </div>

                <div>
                  <label
                    htmlFor="cp_project_url"
                    className="block text-sm font-medium text-gray-700"
                  >
                    {t('fieldProjectUrl')}
                  </label>
                  <input
                    type="url"
                    id="cp_project_url"
                    name="project_url"
                    defaultValue={formData.fields.project_url}
                    placeholder={t('fieldProjectUrlPlaceholder')}
                    className="mt-1 block w-full rounded-md border border-gray-300 px-3 py-2 text-sm focus:border-cdcf-gold focus:ring-1 focus:ring-cdcf-gold focus:outline-none"
                  />
                </div>

                <div>
                  <label
                    htmlFor="cp_github_url"
                    className="block text-sm font-medium text-gray-700"
                  >
                    {t('fieldGithubUrl')}
                  </label>
                  <input
                    type="url"
                    id="cp_github_url"
                    name="github_url"
                    defaultValue={formData.fields.github_url}
                    placeholder={t('fieldGithubUrlPlaceholder')}
                    className="mt-1 block w-full rounded-md border border-gray-300 px-3 py-2 text-sm focus:border-cdcf-gold focus:ring-1 focus:ring-cdcf-gold focus:outline-none"
                  />
                </div>

                <hr className="my-2 border-gray-200" />

                <div>
                  <label
                    htmlFor="cp_submitter_name"
                    className="block text-sm font-medium text-gray-700"
                  >
                    {t('fieldYourName')} <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    id="cp_submitter_name"
                    name="submitter_name"
                    required
                    defaultValue={formData.fields.submitter_name}
                    placeholder={t('fieldYourNamePlaceholder')}
                    className="mt-1 block w-full rounded-md border border-gray-300 px-3 py-2 text-sm focus:border-cdcf-gold focus:ring-1 focus:ring-cdcf-gold focus:outline-none"
                  />
                </div>

                <div>
                  <label
                    htmlFor="cp_submitter_email"
                    className="block text-sm font-medium text-gray-700"
                  >
                    {t('fieldYourEmail')}{' '}
                    <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="email"
                    id="cp_submitter_email"
                    name="submitter_email"
                    required
                    defaultValue={formData.fields.submitter_email}
                    placeholder={t('fieldYourEmailPlaceholder')}
                    className="mt-1 block w-full rounded-md border border-gray-300 px-3 py-2 text-sm focus:border-cdcf-gold focus:ring-1 focus:ring-cdcf-gold focus:outline-none"
                  />
                </div>

                <button
                  type="submit"
                  disabled={status === 'sending_code'}
                  className="cdcf-btn-primary w-full rounded-lg px-6 py-3 text-sm font-medium disabled:opacity-60"
                >
                  {status === 'sending_code' ? t('sendingCode') : t('sendCode')}
                </button>
              </form>
            </>
          )}
        </div>
      </dialog>
    </>
  )
}
