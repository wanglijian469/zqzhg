// @vitest-environment jsdom
import {afterEach, beforeEach, expect, it, vi} from 'vitest';
import {cleanup, render, screen, waitFor, within} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {BrowserRouter} from 'react-router-dom';
import {api, body} from './api';
import {MerchantAgreementPrompt} from './merchant-agreement-prompt';
import {operationText} from './operation-labels';

const keys = ['terms', 'privacy', 'showroom-agreement'];
const docs = (version: number) => keys.map((key, i) => ({
  id: version * 10 + i, key, version, digest: key + '-' + version, title: key, title_en: key,
}));
const writes = vi.fn();
const submit = vi.fn();
let version: number, failAcceptance: boolean;
let accepted: {document_id: number; digest: string}[];

beforeEach(() => {
  version = 1; accepted = []; failAcceptance = false;
  writes.mockReset(); submit.mockReset();
  sessionStorage.setItem('zqzt.merchant', 'fixture');
  vi.stubGlobal('fetch', vi.fn(async (url: string, options?: RequestInit) => {
    if (url.endsWith('/merchant/verification')) return Response.json({documents: docs(version), acceptances: accepted});
    if (url.endsWith('/merchant/service-acceptances')) {
      const data = JSON.parse(options?.body as string);
      writes(data);
      if (failAcceptance) return Response.json({error: {code: 'network_error'}}, {status: 503});
      if (data.agreements.some((d: {version: number}) => d.version !== version)) {
        return Response.json({error: {code: 'agreement_required'}}, {status: 409});
      }
      accepted = [...accepted, ...docs(version).map(d => ({document_id: d.id, digest: d.digest}))];
      return Response.json({ok: true});
    }
    if (url.endsWith('/contents/12/submit')) submit(JSON.parse(options?.body as string));
    return Response.json({});
  }));
});
afterEach(() => {cleanup(); vi.unstubAllGlobals(); sessionStorage.clear();});

function flow() {
  render(<BrowserRouter><MerchantAgreementPrompt/><textarea aria-label="草稿" defaultValue="原有草稿"/>
    <button onClick={() => void api('/merchant/contents/12/submit', {method:'POST', body:body({revision_id: 7})}, 'merchant').catch(() => {})}>
      提交资料
    </button></BrowserRouter>);
  return userEvent.setup();
}
const open = async (user: ReturnType<typeof userEvent.setup>) => {
  await user.click(screen.getByRole('button', {name:'提交资料'}));
  return screen.findByRole('dialog');
};
const accept = (user: ReturnType<typeof userEvent.setup>) => user.click(screen.getByRole('button', {name:'同意并继续'}));

it('only records confirmed versions, skips repeat confirmation and refreshes a superseded version', async () => {
  const user = flow();
  const dialog = await open(user);
  expect(writes).not.toHaveBeenCalled();
  expect(submit).not.toHaveBeenCalled();
  expect(within(dialog).getByRole('link', {name:'terms · v1'}).getAttribute('href')).toBe('/services/terms?version=1');
  version = 2;
  await accept(user);
  await screen.findByRole('link', {name:'terms · v2'});
  expect(submit).not.toHaveBeenCalled();
  await accept(user);
  await waitFor(() => expect(submit).toHaveBeenCalledTimes(1));
  expect(writes).toHaveBeenLastCalledWith({
    agreements: docs(2).map(({key, version, digest}) => ({key,version,digest})), source:'web',
  });
  await user.click(screen.getByRole('button', {name:'提交资料'}));
  await waitFor(() => expect(submit).toHaveBeenCalledTimes(2));
  expect(writes).toHaveBeenCalledTimes(2);
  expect(screen.queryByRole('dialog')).toBeNull();
});

it('keeps the draft on cancellation and can retry a failed confirmation', async () => {
  const user = flow();
  const dialog = await open(user);
  await user.click(within(dialog).getByRole('button', {name:'cancel'}));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect((screen.getByLabelText('草稿') as HTMLTextAreaElement).value).toBe('原有草稿');
  expect(writes).not.toHaveBeenCalled();
  expect(submit).not.toHaveBeenCalled();
  failAcceptance = true;
  await open(user);
  await accept(user);
  await screen.findByRole('alert');
  expect(submit).not.toHaveBeenCalled();
  failAcceptance = false;
  await accept(user);
  await waitFor(() => expect(submit).toHaveBeenCalledTimes(1));
});

it('keeps translated audit labels', () => {
  expect(operationText('phone_password_login', 'zh')).toBe('密码登录');
  expect(operationText('visitor_registered', 'zh')).toBe('普通账号注册');
  expect(operationText('unknown', 'en')).toBe('Other activity');
});
