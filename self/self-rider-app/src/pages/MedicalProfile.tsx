import { useEffect, useState } from 'react';
import { Plus, Save, Trash2, UserCheck } from 'lucide-react';
import {
  getMedicalProfile,
  getStoredRiderId,
  upsertMedicalProfile,
  type EmergencyContactDto,
} from '../services/selfApi';

export function MedicalProfile() {
  const [riderId, setRiderId] = useState<string | null>(() => getStoredRiderId());
  const [fullName, setFullName] = useState('Arjun Verma');
  const [phone, setPhone] = useState('+919900112233');
  const [bloodGroup, setBloodGroup] = useState('O+');
  const [allergies, setAllergies] = useState('Penicillin');
  const [medicalConditions, setMedicalConditions] = useState('None known');
  const [emergencyNotes, setEmergencyNotes] = useState('');
  const [vehicleType, setVehicleType] = useState<'TWO_WHEELER' | 'FOUR_WHEELER'>('TWO_WHEELER');
  const [vehiclePlate, setVehiclePlate] = useState('KA-01-XY-9090');
  const [consentAutoDispatch, setConsentAutoDispatch] = useState(true);
  const [contacts, setContacts] = useState<EmergencyContactDto[]>([
    { name: 'Priya Verma', phone: '+919900445566', relationship: 'Sister', priority: 1 },
  ]);
  const [statusMsg, setStatusMsg] = useState<string>('');

  useEffect(() => {
    if (!riderId) return;
    void getMedicalProfile(riderId)
      .then((p) => {
        setFullName(p.fullName);
        setPhone(p.phone);
        setBloodGroup(p.bloodGroup);
        setAllergies(p.allergies);
        setMedicalConditions(p.medicalConditions);
        setEmergencyNotes(p.emergencyNotes);
        setVehicleType(p.vehicleType);
        setVehiclePlate(p.vehiclePlate);
        setConsentAutoDispatch(p.consentAutoDispatch);
        if (p.emergencyContacts.length > 0) {
          setContacts(p.emergencyContacts);
        }
      })
      .catch(() => undefined);
  }, [riderId]);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setStatusMsg('Saving Medical ID...');
    try {
      const saved = await upsertMedicalProfile({
        riderId: riderId ?? undefined,
        fullName,
        phone,
        bloodGroup,
        allergies,
        medicalConditions,
        emergencyNotes,
        vehicleType,
        vehiclePlate,
        consentAutoDispatch,
        emergencyContacts: contacts,
      });
      setRiderId(saved.riderId);
      setStatusMsg(`Saved! Active Rider ID: ${saved.riderId}`);
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Save failed');
    }
  }

  return (
    <div className="page-body">
      <form className="card form-grid" onSubmit={(e) => void handleSave(e)}>
        <div className="card-title">
          <span>Rider Medical ID &amp; Vehicle</span>
          {riderId && (
            <span className="state-pill state-armed">
              <UserCheck size={13} /> Synced
            </span>
          )}
        </div>

        <div>
          <label className="field-label">Full Name</label>
          <input className="input" value={fullName} onChange={(e) => setFullName(e.target.value)} required />
        </div>

        <div className="hud-grid">
          <div>
            <label className="field-label">SIM Phone (for IVR call)</label>
            <input className="input" value={phone} onChange={(e) => setPhone(e.target.value)} required />
          </div>
          <div>
            <label className="field-label">Blood Group</label>
            <select className="select" value={bloodGroup} onChange={(e) => setBloodGroup(e.target.value)}>
              {['O+', 'O-', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'UNKNOWN'].map((bg) => (
                <option key={bg} value={bg}>
                  {bg}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="hud-grid">
          <div>
            <label className="field-label">Vehicle Type</label>
            <select
              className="select"
              value={vehicleType}
              onChange={(e) => setVehicleType(e.target.value as 'TWO_WHEELER' | 'FOUR_WHEELER')}
            >
              <option value="TWO_WHEELER">Two-Wheeler</option>
              <option value="FOUR_WHEELER">Four-Wheeler</option>
            </select>
          </div>
          <div>
            <label className="field-label">License Plate</label>
            <input className="input" value={vehiclePlate} onChange={(e) => setVehiclePlate(e.target.value)} />
          </div>
        </div>

        <div>
          <label className="field-label">Allergies (shared with paramedics on dispatch)</label>
          <input className="input" value={allergies} onChange={(e) => setAllergies(e.target.value)} />
        </div>

        <div>
          <label className="field-label">Medical Conditions</label>
          <input
            className="input"
            value={medicalConditions}
            onChange={(e) => setMedicalConditions(e.target.value)}
          />
        </div>

        <label style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 13 }}>
          <input
            type="checkbox"
            checked={consentAutoDispatch}
            onChange={(e) => setConsentAutoDispatch(e.target.checked)}
          />
          Consent to automatic 108 ambulance dispatch after 45s uncancelled crash alert
        </label>

        <div className="card-title" style={{ marginTop: 8, marginBottom: 4 }}>
          <span>Emergency Contacts (ICE)</span>
          <button
            type="button"
            className="btn"
            style={{ padding: '6px 10px', fontSize: 12 }}
            onClick={() =>
              setContacts((prev) => [
                ...prev,
                { name: '', phone: '+91', relationship: 'Family', priority: prev.length + 1 },
              ])
            }
          >
            <Plus size={14} /> Add
          </button>
        </div>

        {contacts.map((c, idx) => (
          <div
            key={idx}
            style={{
              display: 'grid',
              gridTemplateColumns: '1fr 1fr auto',
              gap: 8,
              alignItems: 'center',
            }}
          >
            <input
              className="input"
              placeholder="Contact Name"
              value={c.name}
              onChange={(e) =>
                setContacts((prev) =>
                  prev.map((item, i) => (i === idx ? { ...item, name: e.target.value } : item))
                )
              }
            />
            <input
              className="input"
              placeholder="+91 Phone"
              value={c.phone}
              onChange={(e) =>
                setContacts((prev) =>
                  prev.map((item, i) => (i === idx ? { ...item, phone: e.target.value } : item))
                )
              }
            />
            <button
              type="button"
              className="btn"
              onClick={() => setContacts((prev) => prev.filter((_, i) => i !== idx))}
              aria-label="Remove contact"
            >
              <Trash2 size={15} />
            </button>
          </div>
        ))}

        <button type="submit" className="btn btn-emerald btn-block">
          <Save size={16} /> Save Medical ID to self-api
        </button>

        {statusMsg && <div style={{ fontSize: 13, color: 'var(--accent-sky)' }}>{statusMsg}</div>}
      </form>
    </div>
  );
}
