import { useState, useEffect } from "react";
import { useAuth } from "../context/AuthContext";
import { db } from "../firebase";
import { collection, addDoc, query, where, getDocs, writeBatch, doc, updateDoc } from "firebase/firestore";

export default function LandlordDashboard() {
  const { userData, logout, user } = useAuth();
  
  const [activeTab, setActiveTab] = useState("overview");

  const [hostels, setHostels] = useState([]);
  const [selectedHostel, setSelectedHostel] = useState(null);
  const [rooms, setRooms] = useState([]);
  const [complaints, setComplaints] = useState([]);
  const [evaluations, setEvaluations] = useState([]);
  
  // Create Form States
  const [hostelName, setHostelName] = useState("");
  const [address, setAddress] = useState("");
  const [imageUrl, setImageUrl] = useState("");
  
  // Edit Form States
  const [editingHostel, setEditingHostel] = useState(null);
  const [editName, setEditName] = useState("");
  const [editAddress, setEditAddress] = useState("");
  const [editImageUrl, setEditImageUrl] = useState("");
  
  // Room Generator States
  const [numRooms, setNumRooms] = useState("");
  const [defaultCapacity, setDefaultCapacity] = useState(4);
  const [defaultRent, setDefaultRent] = useState("");
  const [isGenerating, setIsGenerating] = useState(false);

  const [sortOrder, setSortOrder] = useState("asc"); 

  const fetchHostels = async () => {
    const q = query(collection(db, "hostels"), where("landlordId", "==", user.uid));
    const snap = await getDocs(q);
    setHostels(snap.docs.map(doc => ({ id: doc.id, ...doc.data() })));
  };

  useEffect(() => { 
    fetchHostels(); 
    
    const fetchFeedback = async () => {
      const cq = query(collection(db, "complaints"), where("landlordId", "==", user.uid));
      const cSnap = await getDocs(cq);
      const cData = cSnap.docs.map(d => ({ id: d.id, ...d.data() }));
      cData.sort((a, b) => (b.createdAt?.toDate() || 0) - (a.createdAt?.toDate() || 0));
      setComplaints(cData);

      const eq = query(collection(db, "evaluations"), where("landlordId", "==", user.uid));
      const eSnap = await getDocs(eq);
      const eData = eSnap.docs.map(d => ({ id: d.id, ...d.data() }));
      eData.sort((a, b) => (b.createdAt?.toDate() || 0) - (a.createdAt?.toDate() || 0));
      setEvaluations(eData);
    };
    fetchFeedback();
  }, [user.uid]);

  // Create Hostel
  const handleCreateHostel = async (e) => {
    e.preventDefault();
    await addDoc(collection(db, "hostels"), {
      landlordId: user.uid, name: hostelName, address: address, 
      imageUrl: imageUrl || "https://images.unsplash.com/photo-1555854877-bab0e564b8d5?ixlib=rb-4.0.3&auto=format&fit=crop&w=800&q=80",
      createdAt: new Date()
    });
    setHostelName(""); setAddress(""); setImageUrl(""); fetchHostels();
  };

  // Edit Hostel
  const handleOpenEdit = (hostel) => {
    setEditingHostel(hostel);
    setEditName(hostel.name);
    setEditAddress(hostel.address);
    setEditImageUrl(hostel.imageUrl || "");
  };

  const handleUpdateHostel = async (e) => {
    e.preventDefault();
    try {
      const hostelRef = doc(db, "hostels", editingHostel.id);
      await updateDoc(hostelRef, {
        name: editName, address: editAddress, imageUrl: editImageUrl
      });
      alert("Hostel updated successfully!");
      setEditingHostel(null);
      fetchHostels();
      if (selectedHostel?.id === editingHostel.id) {
        setSelectedHostel({ ...selectedHostel, name: editName, address: editAddress, imageUrl: editImageUrl });
      }
    } catch (err) {
      alert("Failed to update: " + err.message);
    }
  };

  // Update Complaint Status
  const handleUpdateComplaintStatus = async (complaintId, newStatus) => {
    try {
      const complaintRef = doc(db, "complaints", complaintId);
      await updateDoc(complaintRef, { status: newStatus });
      
      // Update local state instantly
      setComplaints(complaints.map(c => 
        c.id === complaintId ? { ...c, status: newStatus } : c
      ));
    } catch (err) {
      alert("Failed to update status: " + err.message);
    }
  };

  const loadRooms = async (hostel) => {
    setSelectedHostel(hostel);
    const q = query(collection(db, "rooms"), where("hostelId", "==", hostel.id));
    const snap = await getDocs(q);
    setRooms(snap.docs.map(doc => ({ id: doc.id, ...doc.data() })));
  };

  const handleGenerateRooms = async (e) => {
    e.preventDefault();
    if (!selectedHostel || !numRooms || !defaultRent) return;
    
    setIsGenerating(true);
    try {
      const batch = writeBatch(db);
      const count = parseInt(numRooms);
      for (let i = 1; i <= count; i++) {
        const roomRef = doc(collection(db, "rooms"));
        batch.set(roomRef, {
          hostelId: selectedHostel.id, landlordId: user.uid, roomNumber: i.toString(),
          capacity: Number(defaultCapacity), rentAmount: Number(defaultRent), tenantIds: [], dueDay: 5
        });
      }
      await batch.commit();
      alert(`Successfully generated ${count} rooms!`);
      setNumRooms(""); setDefaultRent(""); loadRooms(selectedHostel);
    } catch (err) {
      alert("Failed to generate rooms: " + err.message);
    }
    setIsGenerating(false);
  };

  const totalRooms = rooms.length;
  const totalCapacity = rooms.reduce((total, room) => total + room.capacity, 0);
  const totalOccupied = rooms.reduce((total, room) => total + room.tenantIds.length, 0);
  const occupancyRate = totalCapacity > 0 ? Math.round((totalOccupied / totalCapacity) * 100) : 0;

  const sortedRooms = [...rooms].sort((a, b) => {
    const numA = parseInt(a.roomNumber) || 0;
    const numB = parseInt(b.roomNumber) || 0;
    return sortOrder === "asc" ? numA - numB : numB - numA;
  });

  // Helper for status colors
  const getStatusColor = (status) => {
    if (status === "sorted") return "bg-green-100 text-green-800 border-green-200";
    if (status === "seen") return "bg-yellow-100 text-yellow-800 border-yellow-200";
    return "bg-red-100 text-red-800 border-red-200";
  };

  return (
    <div className="min-h-screen bg-gray-50 flex font-sans">
      
      {/* SIDEBAR NAVIGATION */}
      <div className="w-64 bg-slate-900 text-white flex flex-col shadow-2xl z-20">
        <div className="p-6 border-b border-slate-700">
          <h1 className="text-xl font-bold tracking-wider text-blue-400">TOKEN RENTAL</h1>
          <p className="text-xs text-slate-400 mt-1">Landlord Portal</p>
        </div>
        
        <nav className="flex-1 p-4 space-y-2">
          <button onClick={() => setActiveTab("overview")} className={`w-full text-left px-4 py-3 rounded-lg font-medium transition flex items-center gap-3 ${activeTab === "overview" ? "bg-blue-600 text-white shadow-md" : "text-slate-300 hover:bg-slate-800"}`}>
            📊 Dashboard Overview
          </button>
          <button onClick={() => setActiveTab("hostels")} className={`w-full text-left px-4 py-3 rounded-lg font-medium transition flex items-center gap-3 ${activeTab === "hostels" ? "bg-blue-600 text-white shadow-md" : "text-slate-300 hover:bg-slate-800"}`}>
            🏢 My Hostels & Rooms
          </button>
          <button onClick={() => setActiveTab("feedback")} className={`w-full text-left px-4 py-3 rounded-lg font-medium transition flex items-center gap-3 ${activeTab === "feedback" ? "bg-blue-600 text-white shadow-md" : "text-slate-300 hover:bg-slate-800"}`}>
            📢 Complaints & Reviews
          </button>
        </nav>

        <div className="p-4 border-t border-slate-700">
          <div className="bg-slate-800 p-3 rounded-lg mb-4">
            <p className="text-xs text-slate-400">Logged in as</p>
            <p className="font-bold text-sm text-white truncate">{userData.name}</p>
          </div>
          <button onClick={logout} className="w-full bg-red-500 hover:bg-red-600 text-white py-2 rounded-lg font-medium transition">
            Logout
          </button>
        </div>
      </div>

      {/* MAIN CONTENT */}
      <div className="flex-1 p-8 overflow-y-auto h-screen">
        
        <div className="flex justify-between items-center mb-8">
          <div>
            <h2 className="text-2xl font-bold text-slate-800 capitalize">
              {activeTab === "overview" ? "Dashboard Overview" : activeTab === "hostels" ? "My Properties" : "Feedback & Complaints"}
            </h2>
            <p className="text-slate-500">Manage your hostels and monitor occupancy</p>
          </div>
        </div>

        {/* TAB: OVERVIEW */}
        {activeTab === "overview" && (
          <div className="space-y-6">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              <div className="bg-white p-6 rounded-2xl shadow-sm border border-gray-100 flex items-center justify-between">
                <div>
                  <p className="text-sm text-gray-500 font-medium">Total Hostels</p>
                  <p className="text-3xl font-bold text-slate-800">{hostels.length}</p>
                </div>
                <div className="bg-blue-50 p-4 rounded-full text-2xl">🏢</div>
              </div>
              <div className="bg-white p-6 rounded-2xl shadow-sm border border-gray-100 flex items-center justify-between">
                <div>
                  <p className="text-sm text-gray-500 font-medium">Total Rooms</p>
                  <p className="text-3xl font-bold text-slate-800">{totalRooms}</p>
                </div>
                <div className="bg-indigo-50 p-4 rounded-full text-2xl">🚪</div>
              </div>
              <div className="bg-white p-6 rounded-2xl shadow-sm border border-gray-100 flex items-center justify-between">
                <div>
                  <p className="text-sm text-gray-500 font-medium">Occupancy Rate</p>
                  <p className="text-3xl font-bold text-slate-800">{occupancyRate}%</p>
                </div>
                <div className="bg-green-50 p-4 rounded-full text-2xl">📈</div>
              </div>
            </div>

            <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-8">
              <h3 className="text-xl font-bold text-slate-800 mb-6">Create a New Hostel</h3>
              <form onSubmit={handleCreateHostel} className="flex flex-col md:flex-row gap-4">
                <input type="text" placeholder="Hostel Name" value={hostelName} onChange={e => setHostelName(e.target.value)} required className="flex-1 p-3 border border-gray-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500" />
                <input type="text" placeholder="Address" value={address} onChange={e => setAddress(e.target.value)} required className="flex-1 p-3 border border-gray-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500" />
                <input type="url" placeholder="Image URL (Optional)" value={imageUrl} onChange={e => setImageUrl(e.target.value)} className="flex-1 p-3 border border-gray-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500" />
                <button type="submit" className="bg-blue-600 hover:bg-blue-700 text-white px-8 py-3 rounded-xl font-bold transition shadow-sm">Add Hostel</button>
              </form>
            </div>

            <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-8">
              <h3 className="text-xl font-bold text-slate-800 mb-6">Your Hostels</h3>
              {hostels.length === 0 ? (
                <p className="text-gray-500 italic">You haven't created any hostels yet.</p>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {hostels.map(h => (
                    <div key={h.id} className="p-4 border border-gray-200 rounded-xl hover:shadow-md transition flex justify-between items-center bg-gray-50">
                      <div className="flex items-center gap-4">
                        {h.imageUrl && (
                          <img src={h.imageUrl} alt={h.name} className="w-16 h-16 rounded-lg object-cover border border-gray-200" />
                        )}
                        <div>
                          <h4 className="font-bold text-slate-800">{h.name}</h4>
                          <p className="text-sm text-gray-500">📍 {h.address}</p>
                        </div>
                      </div>
                      <div className="flex gap-2">
                        <button onClick={() => handleOpenEdit(h)} className="bg-white border border-gray-300 text-slate-700 px-3 py-2 rounded-lg text-sm font-bold shadow-sm hover:bg-gray-100 transition">Edit</button>
                        <button onClick={() => { loadRooms(h); setActiveTab("hostels"); }} className="bg-blue-600 text-white px-3 py-2 rounded-lg text-sm font-bold shadow-sm hover:bg-blue-700 transition">Manage</button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB: HOSTELS & ROOMS */}
        {activeTab === "hostels" && (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="lg:col-span-1 space-y-4">
              <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-6">
                <h3 className="text-lg font-bold text-slate-800 mb-4">Select a Hostel</h3>
                <ul className="space-y-2">
                  {hostels.map(h => (
                    <li key={h.id}>
                      <button onClick={() => loadRooms(h)} className={`w-full text-left p-4 rounded-xl border transition font-medium ${selectedHostel?.id === h.id ? "bg-blue-600 border-blue-600 text-white shadow-md" : "bg-gray-50 border-gray-200 hover:bg-gray-100 text-slate-700"}`}>
                        {h.name}
                        <span className={`text-xs block mt-1 ${selectedHostel?.id === h.id ? "text-blue-200" : "text-gray-500"}`}>📍 {h.address}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            </div>

            <div className="lg:col-span-2 space-y-6">
              {selectedHostel ? (
                <>
                  <div className="flex gap-4">
                    <div className="flex-1 bg-blue-50 border border-blue-100 p-4 rounded-xl">
                      <p className="text-sm text-blue-800 font-medium">Total Rooms</p>
                      <p className="text-2xl font-bold text-blue-900">{totalRooms}</p>
                    </div>
                    <div className="flex-1 bg-green-50 border border-green-100 p-4 rounded-xl">
                      <p className="text-sm text-green-800 font-medium">Total Capacity</p>
                      <p className="text-2xl font-bold text-green-900">{totalCapacity} Beds</p>
                    </div>
                    <div className="flex-1 bg-purple-50 border border-purple-100 p-4 rounded-xl">
                      <p className="text-sm text-purple-800 font-medium">Occupied</p>
                      <p className="text-2xl font-bold text-purple-900">{totalOccupied} Tenants</p>
                    </div>
                  </div>

                  <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-6">
                    <h3 className="text-lg font-bold text-slate-800 mb-4">Auto-Generate Rooms for {selectedHostel.name}</h3>
                    <form onSubmit={handleGenerateRooms} className="flex flex-wrap gap-4 items-end bg-gray-50 p-4 rounded-xl border border-gray-200">
                      <div>
                        <label className="text-xs text-gray-500 font-bold block mb-1">Number of Rooms</label>
                        <input type="number" placeholder="e.g. 10" value={numRooms} onChange={e => setNumRooms(e.target.value)} required className="p-3 border border-gray-300 rounded-lg w-28 focus:outline-none focus:ring-2 focus:ring-blue-500" />
                      </div>
                      <div>
                        <label className="text-xs text-gray-500 font-bold block mb-1">Beds per Room</label>
                        <select value={defaultCapacity} onChange={e => setDefaultCapacity(e.target.value)} className="p-3 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500">
                          <option value={2}>2 Beds</option>
                          <option value={4}>4 Beds</option>
                        </select>
                      </div>
                      <div>
                        <label className="text-xs text-gray-500 font-bold block mb-1">Rent per Room (KES)</label>
                        <input type="number" placeholder="e.g. 5000" value={defaultRent} onChange={e => setDefaultRent(e.target.value)} required className="p-3 border border-gray-300 rounded-lg w-36 focus:outline-none focus:ring-2 focus:ring-blue-500" />
                      </div>
                      <button type="submit" disabled={isGenerating} className="bg-slate-800 hover:bg-black text-white px-6 py-3 rounded-lg font-bold transition">
                        {isGenerating ? "Generating..." : "Generate"}
                      </button>
                    </form>
                  </div>

                  <div className="flex justify-between items-center mb-2 mt-6">
                    <h3 className="text-lg font-bold text-slate-800">Generated Rooms</h3>
                    <select value={sortOrder} onChange={(e) => setSortOrder(e.target.value)} className="text-sm p-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-1 focus:ring-blue-500 bg-white">
                      <option value="asc">Sort: Room No. (Ascending)</option>
                      <option value="desc">Sort: Room No. (Descending)</option>
                    </select>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {rooms.length === 0 ? (
                      <p className="text-gray-500 italic col-span-2">No rooms generated yet.</p>
                    ) : (
                      sortedRooms.map(r => {
                        const bedsAvailable = r.capacity - r.tenantIds.length;
                        return (
                          <div key={r.id} className="bg-white p-5 border border-gray-200 rounded-xl shadow-sm">
                            <div className="flex justify-between items-start mb-3">
                              <h4 className="font-bold text-lg text-slate-800">Room {r.roomNumber}</h4>
                              <span className={`text-xs px-2 py-1 rounded-full font-bold ${bedsAvailable === 0 ? "bg-red-100 text-red-700" : "bg-green-100 text-green-700"}`}>
                                {bedsAvailable === 0 ? "FULL" : `${bedsAvailable} Beds Left`}
                              </span>
                            </div>
                            <div className="space-y-1 text-sm text-gray-600">
                              <p><span className="font-semibold text-gray-800">Capacity:</span> {r.capacity} Tenants</p>
                              <p><span className="font-semibold text-gray-800">Rent:</span> KES {r.rentAmount}</p>
                              <p><span className="font-semibold text-gray-800">Occupied:</span> {r.tenantIds.length} / {r.capacity}</p>
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                </>
              ) : (
                <div className="bg-white p-10 rounded-2xl text-center border border-gray-100">
                  <p className="text-4xl mb-4">🏢</p>
                  <h3 className="text-xl font-bold text-slate-800 mb-2">No Hostel Selected</h3>
                  <p className="text-slate-500">Select a hostel from the left to view or generate rooms.</p>
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB: FEEDBACK (With Dropdowns & Evaluations) */}
        {activeTab === "feedback" && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            
            {/* Complaints List with Status Dropdown */}
            <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-8">
              <h3 className="text-xl font-bold text-slate-800 mb-6 border-b pb-2">Tenant Complaints</h3>
              {complaints.length === 0 ? (
                <p className="text-gray-500 italic">No complaints received.</p>
              ) : (
                <div className="space-y-4">
                  {complaints.map(c => (
                    <div key={c.id} className="p-4 bg-gray-50 rounded-xl border border-gray-200">
                      <div className="flex justify-between items-start mb-2">
                        <div>
                          <p className="font-bold text-slate-800">{c.tenantName}</p>
                          <span className="text-xs text-gray-500 font-medium">Room {c.roomNumber}</span>
                        </div>
                        
                        {/* STATUS DROPDOWN */}
                        <div className="flex flex-col items-end gap-2">
                          <select 
                            value={c.status || "unread"}
                            onChange={(e) => handleUpdateComplaintStatus(c.id, e.target.value)}
                            className={`text-xs font-bold px-3 py-1.5 rounded-lg border focus:outline-none cursor-pointer ${getStatusColor(c.status)}`}
                          >
                            <option value="unread">🔴 Unread</option>
                            <option value="seen">🟡 Seen</option>
                            <option value="sorted">🟢 Sorted</option>
                          </select>
                        </div>
                      </div>
                      <p className="text-sm text-gray-700 mt-2">{c.message}</p>
                      <p className="text-xs text-gray-400 mt-3">{new Date(c.createdAt?.toDate()).toLocaleString()}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Evaluations List (Tenants who left) */}
            <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-8">
              <h3 className="text-xl font-bold text-slate-800 mb-6 border-b pb-2">Departed Tenants (Evaluations)</h3>
              {evaluations.length === 0 ? (
                <p className="text-gray-500 italic">No evaluations submitted yet.</p>
              ) : (
                <div className="space-y-4">
                  {evaluations.map(e => (
                    <div key={e.id} className="p-4 bg-gray-50 rounded-xl border border-gray-200">
                      <div className="flex justify-between items-start mb-2">
                        <p className="font-bold text-slate-800">{e.tenantName}</p>
                        <div className="text-yellow-400 text-lg">{"★".repeat(e.rating)}{"☆".repeat(5 - e.rating)}</div>
                      </div>
                      <p className="text-sm text-gray-700 italic">"{e.review}"</p>
                      <p className="text-xs text-gray-500 mt-2 bg-gray-100 p-2 rounded-lg inline-block">Stayed in {e.hostelName} - Room {e.roomNumber}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>

          </div>
        )}

      </div>

      {/* EDIT HOSTEL MODAL */}
      {editingHostel && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex justify-center items-center p-4 z-50">
          <div className="bg-white rounded-2xl shadow-xl p-8 w-full max-w-md">
            <h2 className="text-2xl font-bold text-slate-800 mb-6">Edit Hostel Details</h2>
            <form onSubmit={handleUpdateHostel} className="space-y-4">
              <div>
                <label className="block text-sm font-semibold text-slate-700 mb-1">Hostel Name</label>
                <input type="text" value={editName} onChange={(e) => setEditName(e.target.value)} required className="w-full p-3 border border-gray-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500" />
              </div>
              <div>
                <label className="block text-sm font-semibold text-slate-700 mb-1">Address</label>
                <input type="text" value={editAddress} onChange={(e) => setEditAddress(e.target.value)} required className="w-full p-3 border border-gray-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500" />
              </div>
              <div>
                <label className="block text-sm font-semibold text-slate-700 mb-1">Hostel Image URL</label>
                <input type="url" value={editImageUrl} onChange={(e) => setEditImageUrl(e.target.value)} placeholder="https://..." className="w-full p-3 border border-gray-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500" />
                {editImageUrl && <img src={editImageUrl} alt="Preview" className="mt-2 h-20 w-full object-cover rounded-lg border border-gray-200" />}
              </div>
              <div className="flex gap-3 mt-6">
                <button type="submit" className="flex-1 bg-blue-600 hover:bg-blue-700 text-white py-3 rounded-xl font-bold transition">Save Changes</button>
                <button type="button" onClick={() => setEditingHostel(null)} className="flex-1 bg-gray-100 hover:bg-gray-200 text-gray-700 py-3 rounded-xl font-bold transition">Cancel</button>
              </div>
            </form>
          </div>
        </div>
      )}

    </div>
  );
}