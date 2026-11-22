import {useRef, useState, type FormEvent} from 'react';
import {Link} from 'react-router-dom';
import {api, APIError, body} from './api';
import {ErrorState, useLanguage} from './ui';

const contactLabels = {phone: 'consultationPhone', wechat: 'consultationWeChat', email: 'consultationEmail'} as const;
export type ConsultationContactMethod = keyof typeof contactLabels;
export {contactLabels};

export function ProductConsultationForm({productId}: {productId: number}) {
  const {t} = useLanguage();
  const [message, setMessage] = useState('');
  const [method, setMethod] = useState<ConsultationContactMethod>('phone');
  const [contacts, setContacts] = useState({phone: '', wechat: '', email: ''});
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState('');
  const submitting = useRef(false);
  const attempt = useRef<{content: string; id: string} | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting.current) return;
    if (!consent) {
      setError('consultation_consent_required');
      return;
    }
    const data = {message: message.trim(), contact_method: method, contact: contacts[method].trim(), consent};
    if (!data.message || Array.from(data.message).length > 1000) {
      setError('invalid_consultation_message');
      return;
    }
    const content = body(data);
    if (attempt.current?.content !== content) {
      const bytes = crypto.getRandomValues(new Uint8Array(16));
      attempt.current = {content, id: Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('')};
    }
    submitting.current = true;
    setBusy(true);
    setError('');
    try {
      await api('/public/products/' + productId + '/consultations', {
        method: 'POST', body: body({...data, request_id: attempt.current.id}),
      });
      setMessage('');
      setContacts({phone: '', wechat: '', email: ''});
      setConsent(false);
      attempt.current = null;
      setSent(true);
    } catch (failure) {
      const code = failure instanceof APIError ? failure.code : 'network_error';
      if (code === 'consultation_request_conflict') attempt.current = null;
      setError(code);
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  return <section className="section product-consultation" aria-labelledby="product-consultation-title">
    <h2 id="product-consultation-title">{t('productConsultations')}</h2>
    {sent ? <p className="notice success" role="status">{t('consultationSent')}</p> :
      <form onSubmit={submit}>
        <fieldset disabled={busy}>
          <label>{t('consultationMessage')}
            <textarea rows={4} required value={message} onChange={event => setMessage(event.target.value)}
              maxLength={2000} aria-describedby="consultation-message-length"/>
            <small className="muted" id="consultation-message-length">{Array.from(message).length} / 1,000</small>
          </label>
          <div className="consultation-field-grid">
            <label>{t('consultationContactMethod')}
              <select value={method} onChange={event => setMethod(event.target.value as ConsultationContactMethod)}>
                {Object.entries(contactLabels).map(([value, label]) => <option value={value} key={value}>{t(label)}</option>)}
              </select>
            </label>
            <label>{t(contactLabels[method])}
              <input key={method} required type={method === 'phone' ? 'tel' : method === 'email' ? 'email' : 'text'}
                autoComplete={method === 'phone' ? 'tel' : method === 'email' ? 'email' : 'off'} maxLength={254}
                value={contacts[method]} onChange={event => setContacts({...contacts, [method]: event.target.value})}/>
            </label>
          </div>
          <div className="consultation-consent">
            <label><input type="checkbox" required checked={consent} onChange={event => setConsent(event.target.checked)}/><span>{t('consultationConsent')}</span></label>
            <Link to="/services/privacy" target="_blank" rel="noopener">{t('consultationPrivacyPolicy')}</Link>
          </div>
          {error && <ErrorState code={error}/>}
          <button className="button" disabled={busy}>{t(busy ? 'loading' : 'consultationSend')}</button>
        </fieldset>
      </form>}
  </section>;
}
