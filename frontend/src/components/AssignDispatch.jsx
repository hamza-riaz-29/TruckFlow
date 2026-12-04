import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, Clock, Route as RouteIcon } from 'lucide-react';
import api, { errMsg } from '../api/client';
import { useUI } from '../context/UIContext';
import { Field, fmtHours, fromInputDT, Modal, toInputDT, useFetch } from './ui';

/** Assign an available truck + driver to a pending load (creates a dispatch). */
export default function AssignDispatch({ load: initialLoad, onClose, onDone }) {
  const { toast } = useUI();
  const { data: pending } = useFetch(initialLoad ? null : '/loads', { status: 'Pending' });
  const { data: trucks } = useFetch('/trucks', { available_only: true });
  const { data: drivers } = useFetch('/drivers', { available_only: true });
  const [loadId, setLoadId] = useState(initialLoad?.id || '');
  const [truckId, setTruckId] = useState('');
  const [driverId, setDriverId] = useState('');
  const [dispatchDate, setDispatchDate] = useState('');
  const [eta, setEta] = useState('');
  const [etaTouched, setEtaTouched] = useState(false);
  const [notes, setNotes] = useState('');
  const [check, setCheck] = useState(null);
  const [busy, setBusy] = useState(false);

  const load = useMemo(() => initialLoad || (pending || []).find((l) => l.id === loadId), [initialLoad, pending, loadId]);
  const truck = (trucks || []).find((t) => t.id === truckId);

  useEffect(() => {
    if (load) {
      const pu = new Date(load.pickup_date);
      setDispatchDate(toInputDT(pu > new Date() ? pu : new Date()));
    }
  }, [load]);

  // suggest the truck's regular driver when available
  useEffect(() => {
    if (truck?.assigned_driver_id && (drivers || []).some((d) => d.id === truck.assigned_driver_id)) setDriverId(truck.assigned_driver_id);
  }, [truckId]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    setCheck(null);
    if (!load || !truckId || !driverId) return;
    api.post('/dispatches/check', { load_id: load.id, truck_id: truckId, driver_id: driverId })
      .then((r) => {
        setCheck({ ok: true, ...r.data });
        if (!etaTouched && dispatchDate) {
          const e = new Date(new Date(dispatchDate).getTime() + r.data.duration_hours * 3600000);
          setEta(toInputDT(e));
        }
      })
      .catch((e) => setCheck({ ok: false, error: errMsg(e) }));
  }, [load, truckId, driverId, dispatchDate]); // eslint-disable-line react-hooks/exhaustive-deps

  const overweight = truck && load && Number(load.cargo_weight) > Number(truck.capacity_tons);

  const submit = async () => {
    if (!load || !truckId || !driverId) return toast('Select a load, truck and driver', 'error');
    setBusy(true);
    try {
      await api.post('/dispatches', { load_id: load.id, truck_id: truckId, driver_id: driverId, dispatch_date: fromInputDT(dispatchDate), eta: fromInputDT(eta), notes });
      toast(`Load ${load.load_code} dispatched`);
      onDone();
    } catch (e) {
      toast(errMsg(e), 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title="Assign truck & driver" onClose={onClose} size="modal-lg"
      footer={<><button className="btn btn-ghost" onClick={onClose}>Cancel</button><button className="btn btn-primary" disabled={busy || !load || !truckId || !driverId || (check && !check.ok) || overweight} onClick={submit}>{busy ? 'Dispatching…' : 'Confirm dispatch'}</button></>}>
      <div className="form-grid">
        {initialLoad ? (
          <div className="field full">
            <span className="field-label">Load</span>
            <div className="readonly-box"><b className="mono">{load.load_code}</b> · {load.customer_name} · {load.pickup_location} → {load.delivery_location} · {load.cargo_weight} t</div>
          </div>
        ) : (
          <Field label="Pending load" full>
            <select value={loadId} onChange={(e) => setLoadId(e.target.value)}>
              <option value="">— Select a pending load —</option>
              {(pending || []).map((l) => <option key={l.id} value={l.id}>{l.load_code} · {l.customer_name} · {l.pickup_location} → {l.delivery_location} ({l.cargo_weight} t)</option>)}
            </select>
          </Field>
        )}
        <Field label="Available truck" hint={`${(trucks || []).length} available — busy, under maintenance or inactive trucks are excluded`}>
          <select value={truckId} onChange={(e) => setTruckId(e.target.value)}>
            <option value="">— Select truck —</option>
            {(trucks || []).map((t) => {
              const tooSmall = load && Number(load.cargo_weight) > Number(t.capacity_tons);
              return <option key={t.id} value={t.id} disabled={tooSmall}>{t.truck_number} · {t.truck_type} · {t.capacity_tons} t · {t.current_location}{tooSmall ? ' — too small for this load' : ''}</option>;
            })}
          </select>
        </Field>
        <Field label="Available driver" hint={`${(drivers || []).length} available with a valid license`}>
          <select value={driverId} onChange={(e) => setDriverId(e.target.value)}>
            <option value="">— Select driver —</option>
            {(drivers || []).map((d) => <option key={d.id} value={d.id}>{d.full_name} · {d.experience_years} yrs{d.assigned_truck_number ? ` · usually ${d.assigned_truck_number}` : ''}</option>)}
          </select>
        </Field>
        <Field label="Dispatch / pickup date & time"><input type="datetime-local" value={dispatchDate} onChange={(e) => setDispatchDate(e.target.value)} /></Field>
        <Field label="Estimated arrival (ETA)" hint="Calculated from the route; you can adjust it">
          <input type="datetime-local" value={eta} onChange={(e) => { setEta(e.target.value); setEtaTouched(true); }} />
        </Field>
        <Field label="Notes for driver" full><textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
      </div>
      {overweight && <div className="alert alert-error"><AlertTriangle size={16} /> Cargo ({load.cargo_weight} t) exceeds this truck's capacity ({truck.capacity_tons} t).</div>}
      {check?.ok && (
        <div className="alert alert-success">
          <CheckCircle2 size={16} /> Truck and driver are available.
          <span className="inline-meta"><RouteIcon size={14} /> {check.distance_km} km</span>
          <span className="inline-meta"><Clock size={14} /> ~{fmtHours(check.duration_hours)}</span>
          <span className="muted small">({check.source === 'osrm' ? 'road route' : 'distance estimate'})</span>
        </div>
      )}
      {check && !check.ok && <div className="alert alert-error"><AlertTriangle size={16} /> {check.error}</div>}
    </Modal>
  );
}
