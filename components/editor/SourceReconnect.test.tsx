// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import {cleanup,fireEvent,render,screen,act} from "@testing-library/react";
import {afterEach,expect,it,vi} from "vitest";
afterEach(cleanup);
Object.defineProperty(HTMLDialogElement.prototype,"showModal",{configurable:true,value(){this.open=true;}});
Object.defineProperty(HTMLDialogElement.prototype,"close",{configurable:true,value(){this.open=false;}});
import {SourceReconnect} from "./SourceReconnect";
import type {SourceReconnectCoordinator} from "@/lib/media/sourceReconnect";
vi.mock("@/lib/media/sourceHandleStore",()=>({chooseSourceFile:vi.fn(async()=>({status:"unsupported"}))}));

const identity={version:"v1" as const,size:5,lastModified:0,duration:2,width:1920,height:1080,rotation:0 as const,videoCodec:"avc",audioCodec:"aac",sampleSha256:"a".repeat(64)};
const candidate={file:new File(["local"],"new.mp4"),identity,metadata:{container:"video/mp4",duration:2,width:1920,height:1080,rotation:0 as const,videoCodec:"avc",audioCodec:"aac",videoDecodable:true,audioDecodable:true},summary:{fileName:"new.mp4",duration:2,width:1920,height:1080,container:"video/mp4" as const}};

const methods=()=>({retryAccess:vi.fn(),pick:vi.fn(),cancel:vi.fn(),confirm:vi.fn(),keepAll:vi.fn(),forgetLegacy:vi.fn()});
it("keeps captions messaging and uses file-input fallback",async()=>{
 const controller=methods();render(<SourceReconnect coordinator={controller as unknown as SourceReconnectCoordinator} state={{phase:"unavailable"}} saved={{}} cues={[]} attached={false} unsaved={false} outliers={[]} jump={vi.fn()}/>);
 expect(screen.getByRole("status")).toHaveTextContent("captions are saved");expect(screen.getByText(/explicit 2-second/)).toBeVisible();
 await act(async()=>{fireEvent.click(screen.getByRole("button",{name:"Reconnect video"}));});
 fireEvent.change(screen.getByLabelText("Reconnect local video"),{target:{files:[candidate.file]}});expect(controller.pick).toHaveBeenCalledExactlyOnceWith(candidate.file);
});
it("Retry access is a direct user-event call and warning cues jump to text",()=>{
 const controller=methods(),jump=vi.fn(),cue={id:"c",text:"Outlier",startMs:0,endMs:4000,words:[]};
 render(<SourceReconnect coordinator={controller as unknown as SourceReconnectCoordinator} state={{phase:"permission-needed"}} saved={{}} cues={[cue]} attached unsaved outliers={[cue]} jump={jump}/>);
 fireEvent.click(screen.getByRole("button",{name:"Retry access"}));expect(controller.retryAccess).toHaveBeenCalledOnce();
 fireEvent.click(screen.getByRole("button",{name:"Review caption: Outlier"}));expect(jump).toHaveBeenCalledExactlyOnceWith("c");expect(screen.getByText(/MP4 export is disabled/)).toBeVisible();
});
