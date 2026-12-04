import {useEffect,useState} from "react";
import {acceptPreference,withdrawPreference,preference,privacySignal,featureEnabled,initializeAnalytics} from "./analytics";

export default function AnalyticsConsent(){
  const [choice,setChoice]=useState(preference);
  const [available,setAvailable]=useState(false);
  const [blocked,setBlocked]=useState(privacySignal);
  const [open,setOpen]=useState(false);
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
      if(enabled&&current==="ask")setOpen(true);
      if(current==="pending-delete"||(restricted&&current==="accepted")){
        void withdrawPreference().then(ok=>{
          if(!mounted)return;
          setChoice(preference());
          if(!ok){setOpen(true);setError("Deletion could not be confirmed. Please retry.");}
        });
      }
    });
    const sync=()=>{setChoice(preference());setBlocked(privacySignal());};
    window.addEventListener("storage",sync);
    return ()=>{mounted=false;window.removeEventListener("storage",sync);};
  },[]);
  if(!available && choice!=="accepted" && choice!=="pending-delete")return null;
  async function change(accept:boolean){
    if(accept&&(blocked||privacySignal()))return;
    setBusy(true);setError("");
    const ok=accept?await acceptPreference():await withdrawPreference();
    setChoice(preference());setBusy(false);
    if(ok)setOpen(false);else setError(accept?"Analytics could not be enabled. You can still play.":"Deletion could not be confirmed. Analytics is off; please retry deletion.");
  }
  const status=blocked?"Off — browser privacy preference":choice==="accepted"?"On — accepted":choice==="pending-delete"?"Off — deletion pending":choice==="rejected"?"Off — rejected":"Off — awaiting your choice";
  return <aside className="analytics-preferences" aria-label="Privacy preferences">
    {open?<section className="analytics-banner" aria-labelledby="analytics-heading">
      <h2 id="analytics-heading">Optional puzzle analytics</h2>
      <p>Share puzzle progress and other stats to help improve puzzles.</p>
      <details className="analytics-details"><summary>What is shared?</summary><p>Browser-linked puzzle progress, country, broad device details and gameplay statistics, retained for up to 90 days. No login, answers or raw IP addresses are stored in this feature.</p></details>
      <p className="analytics-status" role="status">{status}</p>
      {blocked&&<p id="privacy-block-reason">Your browser sends a Do Not Track or Global Privacy Control signal. We respect it, so analytics stays off.</p>}
      {!available&&<p>Analytics is currently unavailable.</p>}
      {error&&<p role="alert">{error}</p>}
      <div className="analytics-actions">
        <button disabled={busy} onClick={()=>void change(false)}>{choice==="accepted"||choice==="pending-delete"?"Withdraw & delete":"Reject optional"}</button>
        <button disabled={busy||!featureEnabled||!available||blocked||choice==="accepted"||choice==="pending-delete"} aria-describedby={blocked?"privacy-block-reason":undefined} onClick={()=>void change(true)}>Accept analytics</button>
      </div>
      <div className="analytics-links"><a href="https://privacy.kevinp.dev/crossword" target="_blank" rel="noreferrer">Privacy notice</a><button onClick={()=>setOpen(false)} disabled={busy}>Continue playing</button></div>
      <p className="analytics-note">Either choice lets you play normally. Change your preference anytime.</p>
    </section>:<button className="analytics-settings" onClick={()=>{setBlocked(privacySignal());setChoice(preference());setOpen(true);}}>Privacy settings</button>}
  </aside>;
}
