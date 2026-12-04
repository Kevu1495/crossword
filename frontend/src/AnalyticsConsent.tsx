import {useEffect,useState} from "react";
import {acceptPreference,withdrawPreference,preference,privacySignal,featureEnabled,initializeAnalytics,historyAllowed} from "./analytics";

export default function AnalyticsConsent(){
  const [choice,setChoice]=useState(preference);
  const [available,setAvailable]=useState(false);
  const [history,setHistory]=useState(historyAllowed);
  const [blocked,setBlocked]=useState(privacySignal);
  const [open,setOpen]=useState(false);
  const [settingsOpened,setSettingsOpened]=useState(false);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  useEffect(()=>{
    let mounted=true;
    void initializeAnalytics().then(enabled=>{
      if(!mounted)return;
      setAvailable(enabled);
      const restricted=privacySignal();
      setBlocked(restricted);
      const current=preference();
      setChoice(current);
      setHistory(historyAllowed());
      if(enabled&&(current==="ask"||(!restricted&&current==="accepted"&&!historyAllowed())))setOpen(true);
      if(current==="pending-delete"||(restricted&&current==="accepted")){
        void withdrawPreference().then(ok=>{
          if(!mounted)return;
          setChoice(preference());
          if(!ok){setOpen(true);setError("Deletion could not be confirmed. Please retry.");}
        });
      }
    });
    const sync=()=>{setChoice(preference());setBlocked(privacySignal());setHistory(historyAllowed());};
    window.addEventListener("storage",sync);
    return ()=>{mounted=false;window.removeEventListener("storage",sync);};
  },[]);
  async function change(accept:boolean){
    if(accept&&(blocked||privacySignal()))return;
    setBusy(true);setError("");
    const ok=accept?await acceptPreference():await withdrawPreference();
    setChoice(preference());setHistory(historyAllowed());setBusy(false);
    if(ok)setOpen(false);else setError(accept?"Analytics could not be enabled. You can still play.":"Deletion could not be confirmed. Analytics is off; please retry deletion.");
  }
  const status=blocked?"Off — browser privacy preference":choice==="accepted"?(history?"On — accepted":"On — saved progress not yet shared"):choice==="pending-delete"?"Off — deletion pending":choice==="rejected"?"Off — rejected":"Off — awaiting your choice";
  return <aside className="analytics-preferences" aria-label="Privacy preferences">
    {open&&<section className="analytics-banner" aria-labelledby="analytics-heading">
      <h2 id="analytics-heading">Optional puzzle analytics</h2>
      <p>Share this browser’s saved and future puzzle completions and other usage stats so I know when crosswords are solved and can create new ones.</p>
      <p className="analytics-status" role="status">{status}</p>
      {blocked&&<>
        <p id="privacy-block-reason">Your browser sends a Do Not Track or Global Privacy Control signal. We respect it, so analytics stays off.</p>
        <details className="analytics-guide">
          <summary>Browser privacy settings guide</summary>
          <dl>
            <dt>Android</dt><dd>Chrome: ⋮ → Settings → Privacy and security → Do Not Track.</dd>
            <dt>iPhone / iPad</dt><dd>Safari: Settings → Apps → Safari → Privacy &amp; Security. Chrome on iOS has no DNT switch.</dd>
            <dt>Windows</dt><dd>Chrome / Edge: Settings → Privacy → search for Do Not Track.</dd>
            <dt>Mac</dt><dd>Chrome: Settings → Privacy and security → Do Not Track. Safari: Settings → Privacy.</dd>
            <dt>Firefox</dt><dd>Settings → Privacy &amp; Security → Website Privacy Preferences (GPC). On Android, see Enhanced Tracking Protection.</dd>
          </dl>
          <p>Options vary by browser. Safari’s cross-site tracking controls are different from DNT/GPC. You can keep your privacy settings and play normally.</p>
        </details>
      </>}
      {!available&&<p>Analytics is currently unavailable.</p>}
      {error&&<p role="alert">{error}</p>}
      <div className="analytics-actions">
        <button disabled={busy} onClick={()=>void change(false)}>{choice==="accepted"||choice==="pending-delete"?"Withdraw & delete":"Reject optional"}</button>
        <button disabled={busy||!featureEnabled||!available||blocked||(choice==="accepted"&&history)||choice==="pending-delete"} aria-describedby={blocked?"privacy-block-reason":undefined} onClick={()=>void change(true)}>Accept analytics</button>
      </div>
      <div className="analytics-links">{settingsOpened&&<a className="analytics-policy" href="https://privacy.kevinp.dev/crossword" target="_blank" rel="noreferrer">Privacy policy</a>}<button onClick={()=>setOpen(false)} disabled={busy}>Continue playing</button></div>
      <p className="analytics-note">Either choice lets you play normally. Change your preference anytime.</p>
    </section>}
    {!open&&<button className="analytics-settings" onClick={()=>{setBlocked(privacySignal());setChoice(preference());setHistory(historyAllowed());setSettingsOpened(true);setOpen(true);}}>Privacy settings</button>}
  </aside>;
}
