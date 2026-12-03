// @vitest-environment jsdom
import {afterEach, expect, it, vi} from 'vitest';
import {cleanup, render, screen, within} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {api} from './api';
import {configureRuntime} from './runtime-config';
import {Product3DPublic} from './product-3d-public';
import {Product3DParameters} from './product-specifications';
import type {ProductDetails} from './types';

vi.mock('./api', () => ({api:vi.fn()}));
vi.mock('./product-3d-viewer', () => ({default:()=><div>Viewer loaded</div>}));

afterEach(() => {cleanup();vi.clearAllMocks()});

it('opens the viewer only after the visitor selects the available product tab', async () => {
  configureRuntime({version:1,site:{},uploads:{},capabilities:{product_3d:true}});
  vi.mocked(api).mockResolvedValue({version_id:42,ends_at:new Date(Date.now()+60000).toISOString()});
  render(<Product3DPublic productId={1} data={{parameters:''}} fallback={<img alt="Product photo"/>}/>);
  const tab=await screen.findByRole('tab',{name:'3D立体展示'});
  expect(screen.queryByText('Viewer loaded')).toBeNull();
  expect(screen.getByRole('img',{name:'Product photo'})).toBeTruthy();
  await userEvent.setup().click(tab);
  expect(await screen.findByText('Viewer loaded')).toBeTruthy();
});

it('previews four raw values from the matching model and keeps the other models accessible', async () => {
  const details:ProductDetails={series_name:'',features:[],applications:[],images:[],source_pages:[],models:[
    {model_name:'X-01',variant:'A',parameters:[{parameter_name:'另一型号参数',raw_value:'16',raw_unit:'MPa',source_page:1,review_required:false,normalized_value:null,normalized_unit:null}]},
    {model_name:'X-01',variant:'B',parameters:['额定压力','流量','扭矩','转速','安装尺寸'].map(parameter_name=>({parameter_name,raw_value:'1.2300e2',raw_unit:'MPa',source_page:2,review_required:false,normalized_value:null,normalized_unit:null}))},
  ]};
  const {rerender}=render(<Product3DParameters data={{model:'X-01 B',parameters:'',product_details:details}}/>);
  const preview=screen.getByRole('complementary').querySelector('dl')!;
  expect(within(preview).getByText('额定压力')).toBeTruthy();
  expect(within(preview).getAllByText('1.2300e2 MPa')).toHaveLength(4);
  expect(within(preview).queryByText('安装尺寸')).toBeNull();
  expect(within(preview).queryByText('另一型号参数')).toBeNull();
  await userEvent.setup().click(screen.getByText('查看全部参数'));
  expect(screen.getByText('另一型号参数')).toBeTruthy();
  rerender(<Product3DParameters data={{model:'X-01',parameters:'',product_details:details}}/>);
  expect(screen.getByRole('complementary').querySelector('dl')?.textContent).not.toContain('额定压力');
  expect(screen.getByText('查看全部参数')).toBeTruthy();
});
