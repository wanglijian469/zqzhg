import {api, APIError, token} from './api';

export type MerchantAgreement = {id: number; key: string; version: number; digest: string; title: string; title_en: string};
type AgreementState = {documents: MerchantAgreement[]; acceptances: {document_id: number; digest: string}[]};

export async function pendingMerchantAgreements(session: string) {
  const data = await api<AgreementState>('/merchant/verification', {}, 'merchant');
  if (token('merchant') !== session) throw new APIError('sessionExpired');
  if (!Array.isArray(data.documents) || !Array.isArray(data.acceptances)) throw new APIError('agreement_required');
  const documents = ['terms', 'privacy', 'showroom-agreement'].map(key => data.documents.find(doc => doc.key === key));
  if (documents.some(doc => !doc)) throw new APIError('agreement_required');
  return (documents as MerchantAgreement[]).filter(doc => !data.acceptances.some(
    acceptance => acceptance.document_id === doc.id && acceptance.digest === doc.digest));
}

type Prompt = (documents: MerchantAgreement[], session: string) => Promise<void>;
let prompt: Prompt | undefined;
let active: {session: string; result: Promise<void>} | undefined;

export function registerMerchantAgreementPrompt(value: Prompt) {
  prompt = value;
  return () => {if (prompt === value) prompt = undefined;};
}

export async function requireMerchantAgreements() {
  const session = token('merchant');
  if (!session) return;
  if (active?.session === session) return active.result;

  const result = (async () => {
    const documents = await pendingMerchantAgreements(session);
    if (documents.length) {
      if (!prompt) throw new APIError('agreement_required');
      await prompt(documents, session);
    }
    if (token('merchant') !== session) throw new APIError('sessionExpired');
  })();
  active = {session, result};
  try {
    await result;
  } finally {
    if (active?.result === result) active = undefined;
  }
}
