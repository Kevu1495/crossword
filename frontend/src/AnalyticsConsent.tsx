import {useEffect,useState} from "react";
import {acceptPreference,withdrawPreference,preference,privacySignal,featureEnabled,initializeAnalytics} from "./analytics";
export default function AnalyticsConsent(){
  const [choice,setChoice]=useState(preference);
  const [available,setAvailable]=useState(false);
  const [open,setOpen]=useState(false);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  useEffect(()=>{
    let mounted=true;
    void initializeAnalytics().then(enabled=>{if(mounted){setAvailable(enabled);if(enabled&&preference()==="ask"&&!privacySignal())setOpen(true);}});
    const sync=()=>{setChoice(preference());};
    window.addEventListener("storage",sync);
    return ()=>{mounted=false;window.removeEventListener("storage",sync);};
  },[]);
  useEffect(()=>{
    if(preference()==="pending-delete" || (privacySignal()&&preference()==="accepted")){
      void withdrawPreference().then(ok=>{setChoice(preference());if(!ok){setOpen(true);setError("Deletion could not be confirmed. Please retry.");}});
    }
  },[]);
  if(!available && choice!=="accepted" && choice!=="pending-delete")return null;
  async function change(accept:boolean){
    setBusy(true);setError("");
    const ok=accept?await acceptPreference():await withdrawPreference();
    setChoice(preference());setBusy(false);
    if(ok)setOpen(false);else setError(accept?"Analytics could not be enabled. You can still play.":"Deletion could not be confirmed. Analytics is off; please retry deletion.");
  }
  return <aside className="analytics-preferences" aria-label="Privacy preferences">
    {open?<section className="analytics-banner" aria-labelledby="analytics-heading">
      <h2 id="analytics-heading">Optional puzzle analytics</h2>
      <p>Allow the site owner to see this browser’s completed puzzles, remaining inventory, coarse country and device details, daily activity and estimated active solving-time bands. A random browser identifier is stored for up to 90 days. No answers or IP addresses are stored by this feature. No login is required.</p>
      <p>Rejecting does not affect gameplay or saved puzzles. Withdraw consent and delete linked records here at any time. <a href="https://privacy.kevinp.dev/crossword" target="_blank" rel="noreferrer">Privacy notice</a>.</p>
      {error&&<p role="alert">{error}</p>}
      <div className="analytics-actions">
        <button disabled={busy} onClick={()=>void change(false)}>{choice==="accepted"||choice==="pending-delete"?"Withdraw & delete":"Reject optional"}</button>
        {featureEnabled && available && !privacySignal() && choice!=="pending-delete" && <button disabled={busy} onClick={()=>void change(true)}>Accept analytics</button>}
        {choice==="accepted"&&<button disabled={busy} onClick={()=>setOpen(false)}>Close</button>}
      </div>
    </section>:<button className="analytics-settings" onClick={()=>setOpen(true)}>Privacy settings</button>}
  </aside>;
}
