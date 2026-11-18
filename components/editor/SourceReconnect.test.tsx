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
 const controller=methods();render(<SourceReconnect coordinator={controller as unknown as SourceReconnectCoordinator} state={{phase:"unavailable"}} saved={{fileName:"old.mp4"}} cues={[]} attached={false} unsaved={false} outliers={[]} jump={vi.fn()}/>);
 expect(screen.getByRole("status")).toHaveTextContent("captions are saved");expect(screen.queryByText(/explicit 2-second/)).toBeNull();
 await act(async()=>{fireEvent.click(screen.getByRole("button",{name:"Reconnect video"}));});
 fireEvent.change(screen.getByLabelText("Reconnect local video"),{target:{files:[candidate.file]}});expect(controller.pick).toHaveBeenCalledExactlyOnceWith(candidate.file);
});
it("hides the status bar for a never-sourced project and keeps the file fallback",()=>{
 const controller=methods();render(<SourceReconnect coordinator={controller as unknown as SourceReconnectCoordinator} state={{phase:"unavailable"}} saved={{}} cues={[]} attached={false} unsaved={false} outliers={[]} jump={vi.fn()}/>);
 expect(screen.queryByRole("status")).toBeNull();expect(document.querySelector(".cd-source-status-bar")).toBeNull();expect(screen.queryByText(/explicit 2-second/)).toBeNull();expect(document.querySelector(".cd-source-picker")).toBeInTheDocument();
});
it("shows the bar and removal action for a leftover legacy handle without a saved source",()=>{
 const controller=methods();render(<SourceReconnect coordinator={controller as unknown as SourceReconnectCoordinator} state={{phase:"unavailable",legacyHandle:true}} saved={{}} cues={[]} attached={false} unsaved={false} outliers={[]} jump={vi.fn()}/>);
 expect(screen.getByRole("status")).toHaveTextContent("Video not connected");fireEvent.click(screen.getByRole("button",{name:"Remove old saved access"}));expect(controller.forgetLegacy).toHaveBeenCalledOnce();
});
it("shows the reconnect bar for a saved source with no video attached",()=>{
 render(<SourceReconnect coordinator={methods() as unknown as SourceReconnectCoordinator} state={{phase:"unavailable"}} saved={{duration:2}} cues={[]} attached={false} unsaved={false} outliers={[]} jump={vi.fn()}/>);
 expect(screen.getByRole("status")).toHaveTextContent("Video not connected");expect(screen.getByRole("button",{name:"Reconnect video"})).toBeVisible();
});
it("still shows a pick error on a never-sourced project",()=>{
 render(<SourceReconnect coordinator={methods() as unknown as SourceReconnectCoordinator} state={{phase:"error",message:"This file cannot be used."}} saved={{}} cues={[]} attached={false} unsaved={false} outliers={[]} jump={vi.fn()}/>);
 expect(screen.getByText("This file cannot be used.")).toBeVisible();expect(screen.getByRole("status")).toHaveTextContent("Video not connected");
});
it("Retry access is a direct user-event call and warning cues jump to text",()=>{
 const controller=methods(),jump=vi.fn(),cue={id:"c",text:"Outlier",startMs:0,endMs:4000,words:[]};
 render(<SourceReconnect coordinator={controller as unknown as SourceReconnectCoordinator} state={{phase:"permission-needed"}} saved={{}} cues={[cue]} attached unsaved outliers={[cue]} jump={jump}/>);
 fireEvent.click(screen.getByRole("button",{name:"Retry access"}));expect(controller.retryAccess).toHaveBeenCalledOnce();
 fireEvent.click(screen.getByRole("button",{name:"Review caption: Outlier"}));expect(jump).toHaveBeenCalledExactlyOnceWith("c");expect(screen.getByText(/MP4 export is disabled/)).toBeVisible();
});

it("shows old access only when detected, then confirms and hides it after successful removal",()=>{
 const controller=methods();const props={coordinator:controller as unknown as SourceReconnectCoordinator,saved:{fileName:"old.mp4"},cues:[],attached:false,unsaved:false,outliers:[],jump:vi.fn()};
 const {rerender}=render(<SourceReconnect {...props} state={{phase:"unavailable",legacyHandle:false}}/>);
 expect(screen.queryByRole("button",{name:"Remove old saved access"})).not.toBeInTheDocument();
 rerender(<SourceReconnect {...props} state={{phase:"unavailable",legacyHandle:true}}/>);fireEvent.click(screen.getByRole("button",{name:"Remove old saved access"}));expect(controller.forgetLegacy).toHaveBeenCalledOnce();
 rerender(<SourceReconnect {...props} state={{phase:"unavailable",legacyHandle:false,legacyFeedback:{kind:"status",message:"Old saved access removed"}}}/>);
 expect(screen.getByText("Old saved access removed")).toHaveAttribute("role","status");expect(screen.queryByRole("button",{name:"Remove old saved access"})).not.toBeInTheDocument();
});
it("keeps the old access action with accessible failure feedback",()=>{
 render(<SourceReconnect coordinator={methods() as unknown as SourceReconnectCoordinator} state={{phase:"unavailable",legacyHandle:true,legacyFeedback:{kind:"error",message:"Old saved access could not be removed. Try again."}}} saved={{}} cues={[]} attached={false} unsaved={false} outliers={[]} jump={vi.fn()}/>);
 expect(screen.getByRole("alert")).toHaveTextContent("could not be removed");expect(screen.getByRole("button",{name:"Remove old saved access"})).toBeEnabled();
});
it.each([{phase:"attached" as const,attached:true,label:"Video attached",detail:"Stays on this device"},{phase:"checking" as const,attached:false,label:"Checking video?",detail:undefined},{phase:"session-ended" as const,attached:false,label:"Video not connected",detail:"Sign in again before reconnecting a local video."}])("retains status semantics for $phase",({phase,attached,label,detail})=>{
 render(<SourceReconnect coordinator={methods() as unknown as SourceReconnectCoordinator} state={{phase}} saved={{}} cues={[]} attached={attached} unsaved={false} outliers={[]} jump={vi.fn()}/>);
 expect(screen.getByRole("status")).toHaveTextContent(label);if(detail){if(attached)expect(screen.getByRole("button",{name:"Video attached"})).toHaveAttribute("title",detail);else expect(screen.getByRole("status")).toHaveTextContent(detail);}
 if(attached)fireEvent.click(screen.getByRole("button",{name:"Video attached"}));
 expect(screen.getByRole(attached?"menuitem":"button",{name:attached?"Change video":"Reconnect video"})).toBeInTheDocument();expect(screen.queryByRole("button",{name:"Replace video"})).not.toBeInTheDocument();
});
