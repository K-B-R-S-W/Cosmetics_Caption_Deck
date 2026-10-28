// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import {cleanup,fireEvent,render,screen,act} from "@testing-library/react";
import {afterEach,expect,it,vi} from "vitest";
afterEach(cleanup);
Object.defineProperty(HTMLDialogElement.prototype,"showModal",{configurable:true,value(){this.open=true;}});
Object.defineProperty(HTMLDialogElement.prototype,"close",{configurable:true,value(){this.open=false;}});
import {SourceComparison} from "./SourceComparison";

const identity={version:"v1" as const,size:5,lastModified:0,duration:2,width:1920,height:1080,rotation:0 as const,videoCodec:"avc",audioCodec:"aac",sampleSha256:"a".repeat(64)};
const candidate={file:new File(["local"],"new.mp4"),identity,metadata:{container:"video/mp4",duration:2,width:1920,height:1080,rotation:0 as const,videoCodec:"avc",audioCodec:"aac",videoDecodable:true,audioDecodable:true},summary:{fileName:"new.mp4",duration:2,width:1920,height:1080,container:"video/mp4" as const}};

it.each(["probable","unknown","mismatch"] as const)("shows safe %s details with all three choices",comparison=>{
 const cancel=vi.fn(),confirm=vi.fn(),pick=vi.fn();render(<SourceComparison candidate={candidate} comparison={comparison} saved={{fileName:"saved.mp4"}} cancel={cancel} confirm={confirm} pick={pick}/>);
 const dialog=screen.getByRole("dialog");expect(dialog).toHaveTextContent("Saved");expect(dialog).toHaveTextContent("Picked");expect(dialog).toHaveTextContent("Unknown");expect(dialog).not.toHaveTextContent(identity.sampleSha256);
 fireEvent.click(screen.getByRole("button",{name:"Use this file anyway"}));expect(confirm).toHaveBeenCalledOnce();
 fireEvent.click(screen.getByRole("button",{name:"Pick another"}));expect(pick).toHaveBeenCalledOnce();
 fireEvent(dialog,new Event("cancel",{cancelable:true}));expect(cancel).toHaveBeenCalledOnce();
});
it("restores focus after Cancel and does not expose an inactive dialog",async()=>{
 const trigger=document.createElement("button");document.body.append(trigger);trigger.focus();const cancel=vi.fn();
 const props={candidate,comparison:"unknown" as const,saved:{},cancel,confirm:vi.fn(),pick:vi.fn()};
 const {rerender}=render(<SourceComparison {...props}/>);await act(async()=>{});
 fireEvent.click(screen.getByRole("button",{name:"Cancel"}));expect(cancel).toHaveBeenCalledOnce();rerender(<SourceComparison {...props} candidate={undefined}/>);
 expect(trigger).toHaveFocus();expect(screen.queryByRole("dialog")).toBeNull();trigger.remove();
});
