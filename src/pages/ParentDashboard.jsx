import { useState, useEffect } from "react";
import { useAuth } from "../context/AuthContext";
import { db } from "../firebase";
import { collection, query, where, getDocs, doc, updateDoc, runTransaction, serverTimestamp } from "firebase/firestore";
import DueAlert from "../components/DueAlert";

export default function ParentDashboard() {
  const { userData, logout, user, refreshUserData } = useAuth(); 
  
  const [activeTab, setActiveTab] = useState("overview");
  
  const [tenantEmail, setTenantEmail] = useState("");
  const [linkedTenant, setLinkedTenant] = useState(null);
  const [roomData, setRoomData] = useState(null);
  const [hostelData, setHostelData] = useState(null);
  const [payments, setPayments] = useState([]);
  
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [paying, setPaying] = useState(false);

  // Partial Payment State
  const [paymentAmount, setPaymentAmount] = useState("");

  const fetchData = async () => {
    setLoading(true);
    try {
      if (userData.linkedTenantId) {
        const tenantQuery = query(collection(db, "users"), where("__name__", "==", userData.linkedTenantId));
        const tenantSnap = await getDocs(tenantQuery);
        
        if (!tenantSnap.empty) {
          const tenant = { id: tenantSnap.docs[0].id, ...tenantSnap.docs[0].data() };
          setLinkedTenant(tenant);

          const roomsQuery = query(collection(db, "rooms"), where("tenantIds", "array-contains", tenant.id));
          const roomsSnap = await getDocs(roomsQuery);
          if (!roomsSnap.empty) {
            const room = { id: roomsSnap.docs[0].id, ...roomsSnap.docs[0].data() };
            setRoomData(room);

            const hostelsQuery = query(collection(db, "hostels"), where("__name__", "==", room.hostelId));
            const hostelsSnap = await getDocs(hostelsQuery);
            if (!hostelsSnap.empty) setHostelData(hostelsSnap.docs[0].data());
          }

          const payQuery = query(collection(db, "payments"), where("tenantId", "==", tenant.id));
          const paySnap = await getDocs(payQuery);
          const payData = paySnap.docs.map(d => ({ id: d.id, ...d.data() }));
          payData.sort((a, b) => (b.createdAt?.toDate() || 0) - (a.createdAt?.toDate() || 0));
          setPayments(payData);
        }
      }
    } catch (err) {
      console.error("Error fetching data:", err);
    }
    setLoading(false);
  };

  useEffect(() => {
    fetchData();
  }, [userData.linkedTenantId]);

  const handleLinkTenant = async (e) => {
    e.preventDefault();
    setError("");
    try {
      const q = query(collection(db, "users"), where("email", "==", tenantEmail), where("role", "==", "tenant"));
      const snap = await getDocs(q);
      
      if (snap.empty) throw new Error("No tenant found with that email.");
      
      const tenantId = snap.docs[0].id;
      await updateDoc(doc(db, "users", user.uid), { linkedTenantId: tenantId });
      await updateDoc(doc(db, "users", tenantId), { linkedParentId: user.uid });

      alert("Successfully linked to tenant!");
      await refreshUserData(); 
    } catch (err) {
      setError(err.message);
    }
  };

  // --- PARTIAL PAYMENT CALCULATIONS ---
  const currentMonth = new Date().toISOString().slice(0, 7);
  const paidThisMonth = payments
    .filter(p => p.month === currentMonth)
    .reduce((sum, p) => sum + p.amount, 0);
  
  const rentDue = roomData?.rentAmount || 0;
  const remainingBalance = rentDue - paidThisMonth;
  const hasPaidThisMonth = remainingBalance <= 0;

  const handlePayRent = async (e) => {
    e.preventDefault();
    if (!roomData || !linkedTenant) return;
    
    const amountToPay = Number(paymentAmount);
    if (amountToPay <= 0) return alert("Enter a valid amount.");
    if (amountToPay > remainingBalance) return alert(`You only need KES ${remainingBalance} to clear this month.`);

    setPaying(true);
    try {
      const tokensEarned = Math.floor(amountToPay / 1000) * 10;

      await runTransaction(db, async (transaction) => {
        const tenantRef = doc(db, "users", linkedTenant.id);
        const paymentRef = doc(collection(db, "payments"));
        
        transaction.update(tenantRef, { tokenBalance: (linkedTenant.tokenBalance || 0) + tokensEarned });
        transaction.set(paymentRef, {
          tenantId: linkedTenant.id, roomId: roomData.id, landlordId: roomData.landlordId,
          amount: amountToPay, month: currentMonth, paidBy: user.uid, 
          status: "paid", tokensAwarded: tokensEarned, createdAt: serverTimestamp()
        });
      });

      alert(`Payment of KES ${amountToPay} successful on behalf of ${linkedTenant.name}!`);
      setPaymentAmount("");
      await refreshUserData();
      fetchData(); 
    } catch (err) {
      alert("Payment failed: " + err.message);
    }
    setPaying(false);
  };

  if (loading) return <div className="p-10 text-center text-xl font-sans">Loading Dashboard...</div>;

  if (!userData.linkedTenantId) {
    return (
      <div className="min-h-screen bg-gray-50 flex justify-center items-center font-sans p-4">
        <div className="bg-white rounded-2xl shadow-lg border border-gray-100 p-8 max-w-md w-full text-center">
          <div className="bg-blue-100 w-20 h-20 rounded-full flex items-center justify-center mx-auto mb-6 text-3xl">👨‍👩‍👧</div>
          <h2 className="text-2xl font-bold text-slate-800 mb-2">Welcome, {userData.name}</h2>
          <p className="text-slate-500 mb-8 text-sm">To monitor and pay for your child's accommodation, please link your account by entering their student email address below.</p>
          
          {error && <div className="bg-red-50 text-red-600 p-3 rounded-lg text-sm mb-4 border border-red-100">{error}</div>}
          
          <form onSubmit={handleLinkTenant} className="flex flex-col gap-4">
            <input 
              type="email" 
              placeholder="Student's Email Address" 
              value={tenantEmail} 
              onChange={(e) => setTenantEmail(e.target.value)} 
              required 
              className="p-3 border border-gray-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500 text-center"
            />
            <button type="submit" className="bg-blue-600 hover:bg-blue-700 text-white p-3 rounded-xl font-bold transition shadow-sm">
              Link Account
            </button>
          </form>
          <button onClick={logout} className="mt-6 text-sm text-gray-500 hover:text-red-500 transition font-medium">Logout</button>
        </div>
      </div>
    );
  }

  const totalPaid = payments.reduce((sum, p) => sum + p.amount, 0);

  return (
    <div className="min-h-screen bg-gray-50 flex font-sans">
      
      <div className="w-64 bg-slate-900 text-white flex flex-col shadow-2xl z-20">
        <div className="p-6 border-b border-slate-700">
          <h1 className="text-xl font-bold tracking-wider text-blue-400">TOKEN RENTAL</h1>
          <p className="text-xs text-slate-400 mt-1">Parent Portal</p>
        </div>
        
        <nav className="flex-1 p-4 space-y-2">
          <button onClick={() => setActiveTab("overview")} className={`w-full text-left px-4 py-3 rounded-lg font-medium transition flex items-center gap-3 ${activeTab === "overview" ? "bg-blue-600 text-white shadow-md" : "text-slate-300 hover:bg-slate-800"}`}>
            📊 Overview
          </button>
          
          <button onClick={() => setActiveTab("history")} className={`w-full text-left px-4 py-3 rounded-lg font-medium transition flex items-center gap-3 ${activeTab === "history" ? "bg-blue-600 text-white shadow-md" : "text-slate-300 hover:bg-slate-800"}`}>
            🧾 Payment History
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

      <div className="flex-1 p-8 overflow-y-auto h-screen">
        
        <div className="flex justify-between items-center mb-8">
          <div>
            <h2 className="text-2xl font-bold text-slate-800 capitalize">
              {activeTab === "overview" ? "Parent Overview" : "Payment History"}
            </h2>
            <p className="text-slate-500">Managing accommodation for <strong className="text-blue-600">{linkedTenant?.name}</strong></p>
          </div>
        </div>

        {activeTab === "overview" && (
          <div className="space-y-6">
            
            {roomData && (
              <DueAlert dueDay={roomData?.dueDay} hasPaid={hasPaidThisMonth} role="parent" tenantName={linkedTenant?.name} />
            )}

            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              <div className="bg-white p-6 rounded-2xl shadow-sm border border-gray-100 flex items-center justify-between">
                <div>
                  <p className="text-sm text-gray-500 font-medium">Monthly Rent</p>
                  <p className="text-3xl font-bold text-slate-800">KES {rentDue}</p>
                </div>
                <div className="bg-blue-50 p-4 rounded-full text-2xl">🏠</div>
              </div>
              
              <div className="bg-white p-6 rounded-2xl shadow-sm border border-gray-100 flex items-center justify-between">
                <div>
                  <p className="text-sm text-gray-500 font-medium">Total Paid (All Time)</p>
                  <p className="text-3xl font-bold text-slate-800">KES {totalPaid}</p>
                </div>
                <div className="bg-green-50 p-4 rounded-full text-2xl">💳</div>
              </div>
              
              <div className="bg-white p-6 rounded-2xl shadow-sm border border-gray-100 flex items-center justify-between">
                <div>
                  <p className="text-sm text-gray-500 font-medium">Student Tokens</p>
                  <p className="text-3xl font-bold text-slate-800">🪙 {linkedTenant?.tokenBalance || 0}</p>
                </div>
                <div className="bg-yellow-50 p-4 rounded-full text-2xl">🏆</div>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-8">
                <div className="flex items-center gap-4 mb-6 border-b pb-4">
                  <div className="bg-blue-100 p-4 rounded-full text-3xl">🛏️</div>
                  <div>
                    <h3 className="text-xl font-bold text-slate-800">Accommodation Details</h3>
                    <p className="text-slate-500 text-sm">Linked to: {linkedTenant?.email}</p>
                  </div>
                </div>
                
                {roomData ? (
                  <div className="space-y-4">
                    <div className="flex justify-between items-center bg-gray-50 p-4 rounded-xl border border-gray-100">
                      <span className="text-gray-600 font-medium">Hostel</span>
                      <span className="font-bold text-slate-800">{hostelData?.name}</span>
                    </div>
                    <div className="flex justify-between items-center bg-gray-50 p-4 rounded-xl border border-gray-100">
                      <span className="text-gray-600 font-medium">Room Number</span>
                      <span className="font-bold text-slate-800">{roomData.roomNumber}</span>
                    </div>

                    <div className="grid grid-cols-2 gap-4 mt-6">
                      <div className="bg-gray-50 p-4 rounded-xl border border-gray-100">
                        <p className="text-sm text-gray-500">Total Rent</p>
                        <p className="text-xl font-bold text-slate-800">KES {rentDue}</p>
                      </div>
                      <div className={`p-4 rounded-xl border ${hasPaidThisMonth ? "bg-green-50 border-green-200" : "bg-red-50 border-red-200"}`}>
                        <p className={`text-sm ${hasPaidThisMonth ? "text-green-600" : "text-red-500"}`}>Remaining Balance</p>
                        <p className={`text-xl font-bold ${hasPaidThisMonth ? "text-green-700" : "text-red-700"}`}>KES {remainingBalance}</p>
                      </div>
                    </div>

                    {!hasPaidThisMonth ? (
                      <form onSubmit={handlePayRent} className="flex flex-col sm:flex-row gap-3 mt-6">
                        <input 
                          type="number" 
                          placeholder="Enter amount (KES)" 
                          value={paymentAmount}
                          onChange={(e) => setPaymentAmount(e.target.value)}
                          className="flex-1 p-4 border border-gray-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-green-500 font-bold"
                          max={remainingBalance}
                          required
                        />
                        <button type="submit" disabled={paying} className="bg-green-600 hover:bg-green-700 text-white px-8 py-4 rounded-xl font-bold text-lg transition shadow-lg">
                          {paying ? "Processing..." : "Pay Now"}
                        </button>
                      </form>
                    ) : (
                      <div className="bg-green-500 text-white text-center py-4 rounded-xl font-bold text-lg shadow-lg mt-6">
                        ✓ Fully Paid for this month
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="p-6 bg-yellow-50 text-yellow-700 rounded-xl border border-yellow-100 text-center">
                    <p className="text-2xl mb-2">⏳</p>
                    <p className="font-bold">{linkedTenant?.name} has not booked a room yet.</p>
                  </div>
                )}
              </div>

              <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-8 flex flex-col">
                <h3 className="text-xl font-bold text-slate-800 mb-6 border-b pb-2">Recent Payment</h3>
                {payments.length === 0 ? (
                  <div className="flex-1 flex flex-col items-center justify-center text-gray-400">
                    <p className="text-4xl mb-2">🧾</p>
                    <p className="italic">No payments found.</p>
                  </div>
                ) : (
                  <div className="space-y-4">
                    {payments.slice(0, 3).map(p => (
                      <div key={p.id} className="flex justify-between items-center p-4 bg-gray-50 rounded-xl border border-gray-100">
                        <div>
                          <p className="font-bold text-slate-800">{p.month}</p>
                          <p className="text-xs text-gray-500">Paid by: {p.paidBy === user.uid ? "You" : linkedTenant?.name}</p>
                        </div>
                        <div className="text-right">
                          <p className="font-bold text-green-600">KES {p.amount}</p>
                          <p className="text-xs text-green-600 uppercase font-semibold">{p.status}</p>
                        </div>
                      </div>
                    ))}
                    <button onClick={() => setActiveTab("history")} className="w-full py-3 bg-gray-100 hover:bg-gray-200 text-slate-700 font-bold rounded-xl transition mt-4">
                      View Full History
                    </button>
                  </div>
                )}
              </div>

            </div>
          </div>
        )}

        {activeTab === "history" && (
          <div className="max-w-3xl bg-white rounded-2xl shadow-sm border border-gray-100 p-8">
            <h3 className="text-xl font-bold text-slate-800 mb-6">Full Payment History</h3>
            {payments.length === 0 ? (
              <p className="text-gray-500 italic text-center py-10">No payment records found.</p>
            ) : (
              <div className="space-y-4">
                {payments.map(p => (
                  <div key={p.id} className="flex justify-between items-center p-5 bg-gray-50 rounded-xl border border-gray-100">
                    <div>
                      <p className="font-bold text-lg text-slate-800">{p.month}</p>
                      <p className="text-sm text-gray-500">Paid by: {p.paidBy === user.uid ? "You (Parent)" : linkedTenant?.name}</p>
                      <p className="text-xs text-green-600 font-bold uppercase mt-1">{p.status}</p>
                    </div>
                    <div className="text-right">
                      <p className="font-bold text-2xl text-slate-800">KES {p.amount}</p>
                      <p className="text-xs text-slate-500 mt-1">Earned {p.tokensAwarded} 🪙</p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

      </div>
    </div>
  );
}