// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import {cleanup,fireEvent,render,screen,act} from "@testing-library/react";
import {afterEach,expect,it,vi} from "vitest";
afterEach(cleanup);
Object.defineProperty(HTMLDialogElement.prototype,"showModal",{configurable:true,value(){this.open=true;}});
Object.defineProperty(HTMLDialogElement.prototype,"close",{configurable:true,value(){this.open=false;}});
import {SourceTimingReview} from "./SourceTimingReview";

it("lists outliers and requires an explicit keep-all choice",()=>{
 const keep=vi.fn(),pick=vi.fn(),cancel=vi.fn();const cue={id:"c",text:"Keep me",startMs:0,endMs:5000,words:[]};
 render(<SourceTimingReview open cues={[cue]} duration={2} keep={keep} pick={pick} cancel={cancel}/>);
 expect(screen.getByRole("dialog")).toHaveTextContent("All captions will be retained");expect(screen.getByRole("dialog")).toHaveTextContent("Keep me");expect(keep).not.toHaveBeenCalled();
 fireEvent.click(screen.getByRole("button",{name:"Keep all captions and review timing"}));expect(keep).toHaveBeenCalledOnce();
 fireEvent.click(screen.getByRole("button",{name:"Pick another"}));expect(pick).toHaveBeenCalledOnce();
 fireEvent(screen.getByRole("dialog"),new Event("cancel",{cancelable:true}));expect(cancel).toHaveBeenCalledOnce();
});
