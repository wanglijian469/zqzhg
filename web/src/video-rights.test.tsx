// @vitest-environment jsdom
import {afterEach,expect,it,vi} from 'vitest';
import {render,screen,cleanup} from '@testing-library/react';
import {BrowserRouter} from 'react-router-dom';
import {VideoSourceFields} from './video-playback';
import type {ResourceData} from './resources';
const data:ResourceData={title:'视频',title_en:'',description:'',description_en:'',purpose:'company',format:'video',product_id:0,file_media_id:0,cover_media_id:0,page_media_ids:[],video_source:'DOUYIN'};
afterEach(()=>{cleanup();vi.unstubAllGlobals();sessionStorage.clear()});
it('defers agreement confirmation until the manufacturer submits the video',()=>{
 sessionStorage.setItem('zqzt.merchant','test');
 const fetcher=vi.fn(async()=>Response.json({}));
 vi.stubGlobal('fetch',fetcher);
 render(<BrowserRouter><VideoSourceFields data={data} onChange={()=>{}} onCheck={()=>{}} role="merchant" disabled={false}/></BrowserRouter>);
 expect(fetcher).not.toHaveBeenCalled();
 expect(screen.queryByText('我确认该视频由本人发布，或已取得合法展示授权。')).toBeNull();
 expect(screen.queryAllByRole('checkbox')).toHaveLength(0);
 expect(screen.queryByText('服务协议确认')).toBeNull();
});
