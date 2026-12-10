import { useState, useEffect } from "react";
import { useAuth } from "../context/AuthContext";
import { db } from "../firebase";
import { 
  collection, query, where, getDocs, doc, runTransaction, 
  serverTimestamp, updateDoc, arrayUnion, arrayRemove, addDoc 
} from "firebase/firestore";
import DueAlert from "../components/DueAlert";

export default function TenantDashboard() {
  const { userData, logout, user, refreshUserData } = useAuth();
  
  const [activeTab, setActiveTab] = useState("overview");

  const [roomData, setRoomData] = useState(null);
  const [hostelData, setHostelData] = useState(null);
  const [payments, setPayments] = useState([]);
  const [expenses, setExpenses] = useState([]);
  
  const [allHostels, setAllHostels] = useState([]);
  const [expandedHostel, setExpandedHostel] = useState(null);
  const [hostelRooms, setHostelRooms] = useState([]);
  const [isFetchingRooms, setIsFetchingRooms] = useState(false);
  const [sortOrder, setSortOrder] = useState("asc"); 
  
  const [loading, setLoading] = useState(true);
  const [paying, setPaying] = useState(false);
  const [booking, setBooking] = useState(false);

  // Form states
  const [newExpenseName, setNewExpenseName] = useState("");
  const [newExpenseAmount, setNewExpenseAmount] = useState("");
  const [paymentAmount, setPaymentAmount] = useState("");
  
  // Feedback & Complaints States
  const [complaintText, setComplaintText] = useState("");
  const [rating, setRating] = useState(5);
  const [reviewText, setReviewText] = useState("");

  const TOKEN_TO_KES_RATE = 10; 

  const fetchData = async () => {
    setLoading(true);
    try {
      // 1. Get Room
      const roomsQuery = query(collection(db, "rooms"), where("tenantIds", "array-contains", user.uid));
      const roomsSnap = await getDocs(roomsQuery);
      
      if (!roomsSnap.empty) {
        const room = { id: roomsSnap.docs[0].id, ...roomsSnap.docs[0].data() };
        setRoomData(room);

        const hostelsQuery = query(collection(db, "hostels"), where("__name__", "==", room.hostelId));
        const hostelsSnap = await getDocs(hostelsQuery);
        if (!hostelsSnap.empty) setHostelData(hostelsSnap.docs[0].data());
      } else {
        setRoomData(null);
        setHostelData(null);
      }

      // 2. Get all hostels for browsing
      const allHostelsSnap = await getDocs(collection(db, "hostels"));
      setAllHostels(allHostelsSnap.docs.map(d => ({ id: d.id, ...d.data() })));

      // 3. Get Payments
      const payQuery = query(collection(db, "payments"), where("tenantId", "==", user.uid));
      const paySnap = await getDocs(payQuery);
      const payData = paySnap.docs.map(d => ({ id: d.id, ...d.data() }));
      payData.sort((a, b) => (b.createdAt?.toDate() || 0) - (a.createdAt?.toDate() || 0));
      setPayments(payData);

    } catch (error) {
      console.error("Error fetching data:", error);
    }
    setLoading(false);
  };

  useEffect(() => { 
    fetchData(); 
    setExpenses(userData?.customExpenses || []);
  }, [user.uid, userData?.customExpenses]);

  const handleExpandHostel = async (hostelId) => {
    if (expandedHostel === hostelId) {
      setExpandedHostel(null);
      return;
    }
    setExpandedHostel(hostelId);
    setIsFetchingRooms(true);
    setHostelRooms([]);
    try {
      const q = query(collection(db, "rooms"), where("hostelId", "==", hostelId));
      const snap = await getDocs(q);
      setHostelRooms(snap.docs.map(d => ({ id: d.id, ...d.data() })));
    } catch (error) {
      console.error(error);
    }
    setIsFetchingRooms(false);
  };

  const handleBookRoom = async (room) => {
    if (roomData) {
      alert("You are already allocated to a room.");
      return;
    }
    if (!window.confirm(`Book Room ${room.roomNumber}?`)) return;
    setBooking(true);
    try {
      const roomRef = doc(db, "rooms", room.id);
      await runTransaction(db, async (transaction) => {
        const roomSnap = await transaction.get(roomRef);
        const roomData = roomSnap.data();
        if (roomData.tenantIds.length >= roomData.capacity) throw new Error("Room just became full!");
        transaction.update(roomRef, { tenantIds: [...roomData.tenantIds, user.uid] });
      });
      alert("Room booked successfully!");
      fetchData();
      setActiveTab("my-room");
    } catch (err) {
      alert("Booking failed: " + err.message);
    }
    setBooking(false);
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
    if (!roomData) return;
    
    const amountToPay = Number(paymentAmount);
    if (amountToPay <= 0) return alert("Enter a valid amount.");
    if (amountToPay > remainingBalance) return alert(`You only need KES ${remainingBalance} to clear this month.`);

    setPaying(true);
    try {
      const tokensEarned = Math.floor(amountToPay / 1000) * 10;

      await runTransaction(db, async (transaction) => {
        const userRef = doc(db, "users", user.uid);
        const paymentRef = doc(collection(db, "payments"));
        
        transaction.update(userRef, { tokenBalance: (userData.tokenBalance || 0) + tokensEarned });
        transaction.set(paymentRef, {
          tenantId: user.uid, roomId: roomData.id, landlordId: roomData.landlordId,
          amount: amountToPay, month: currentMonth, paidBy: user.uid,
          status: "paid", tokensAwarded: tokensEarned, createdAt: serverTimestamp()
        });
      });

      alert(`Payment of KES ${amountToPay} successful! Earned ${tokensEarned} tokens.`);
      setPaymentAmount("");
      await refreshUserData(); 
      fetchData();
    } catch (err) {
      alert("Payment failed: " + err.message);
    }
    setPaying(false);
  };

  const handleAddExpense = async (e) => {
    e.preventDefault();
    if (!newExpenseName || !newExpenseAmount) return;
    const newExpense = { id: Date.now().toString(), name: newExpenseName, amount: Number(newExpenseAmount) };
    try {
      const userRef = doc(db, "users", user.uid);
      await updateDoc(userRef, { customExpenses: arrayUnion(newExpense) });
      setNewExpenseName(""); setNewExpenseAmount("");
      await refreshUserData();
    } catch (error) { alert("Failed to add expense: " + error.message); }
  };

  const handleRemoveExpense = async (expenseId) => {
    if (!window.confirm("Remove this expense?")) return;
    const expenseToRemove = expenses.find(exp => exp.id === expenseId);
    try {
      const userRef = doc(db, "users", user.uid);
      await updateDoc(userRef, { customExpenses: arrayRemove(expenseToRemove) });
      await refreshUserData();
    } catch (error) { alert("Failed: " + error.message); }
  };

  const handlePayExpenseWithTokens = async (expense) => {
    const tokensNeeded = Math.ceil(expense.amount / TOKEN_TO_KES_RATE);
    if ((userData.tokenBalance || 0) < tokensNeeded) {
      return alert(`You need ${tokensNeeded} tokens, but you only have ${userData.tokenBalance || 0}.`);
    }
    if (!window.confirm(`Pay ${expense.name} (KES ${expense.amount}) using ${tokensNeeded} tokens?`)) return;

    try {
      const userRef = doc(db, "users", user.uid);
      const txRef = doc(collection(db, "tokenTransactions"));

      await runTransaction(db, async (transaction) => {
        transaction.update(userRef, { tokenBalance: userData.tokenBalance - tokensNeeded });
        transaction.set(txRef, {
          tenantId: user.uid, type: "spend", tokensUsed: tokensNeeded,
          amountCovered: expense.amount, reason: expense.name, createdAt: serverTimestamp()
        });
      });

      await updateDoc(userRef, { customExpenses: arrayRemove(expense) });
      alert(`${expense.name} paid successfully!`);
      await refreshUserData();
    } catch (error) { alert("Failed: " + error.message); }
  };

  // --- COMPLAINT & EVALUATION FUNCTIONS ---
  const handleSendComplaint = async (e) => {
    e.preventDefault();
    if (!complaintText.trim()) return;
    try {
      await addDoc(collection(db, "complaints"), {
        tenantId: user.uid,
        tenantName: userData.name,
        landlordId: roomData.landlordId,
        roomId: roomData.id,
        roomNumber: roomData.roomNumber,
        message: complaintText,
        status: "unread",
        createdAt: serverTimestamp()
      });
      alert("Complaint sent to landlord successfully.");
      setComplaintText("");
    } catch (error) {
      alert("Failed to send complaint: " + error.message);
    }
  };

  const handleExitRoom = async (e) => {
    e.preventDefault();
    if (!window.confirm("Are you sure you want to leave this room? This action cannot be undone.")) return;
    
    try {
      await addDoc(collection(db, "evaluations"), {
        tenantId: user.uid,
        tenantName: userData.name,
        landlordId: roomData.landlordId,
        hostelName: hostelData?.name,
        roomNumber: roomData.roomNumber,
        rating: rating,
        review: reviewText,
        createdAt: serverTimestamp()
      });

      const roomRef = doc(db, "rooms", roomData.id);
      await updateDoc(roomRef, {
        tenantIds: arrayRemove(user.uid)
      });

      alert("You have successfully checked out. Thank you for your evaluation!");
      fetchData();
      setActiveTab("overview");
      setReviewText("");
      setRating(5);
    } catch (error) {
      alert("Failed to exit room: " + error.message);
    }
  };

  const handlePrintReceipt = (payment) => {
    const printWindow = window.open('', '_blank');
    printWindow.document.write(`
      <html>
        <head>
          <title>Receipt - ${payment.month}</title>
          <style>
            body { font-family: Arial, sans-serif; padding: 40px; max-width: 600px; margin: auto; }
            .header { text-align: center; margin-bottom: 40px; border-bottom: 2px solid #000; padding-bottom: 20px; }
            .details { margin-bottom: 20px; font-size: 16px; }
            .row { display: flex; justify-content: space-between; margin-bottom: 10px; }
            .total { font-size: 20px; font-weight: bold; border-top: 2px solid #000; padding-top: 10px; margin-top: 20px; }
            .footer { text-align: center; margin-top: 50px; font-size: 12px; color: #666; }
          </style>
        </head>
        <body>
          <div class="header">
            <h1>TOKEN RENTAL SYSTEM</h1>
            <p>Official Rent Receipt</p>
          </div>
          <div class="details">
            <div class="row"><span><strong>Tenant Name:</strong></span> <span>${userData.name}</span></div>
            <div class="row"><span><strong>Payment For:</strong></span> <span>${payment.month}</span></div>
            <div class="row"><span><strong>Date Paid:</strong></span> <span>${new Date().toLocaleDateString()}</span></div>
          </div>
          <div class="total">
            <div class="row"><span>Amount Paid:</span> <span>KES ${payment.amount}</span></div>
            <div class="row"><span>Tokens Earned:</span> <span>${payment.tokensAwarded} 🪙</span></div>
          </div>
          <div class="footer">
            <p>Thank you for your payment.</p>
          </div>
        </body>
      </html>
    `);
    printWindow.document.close();
    printWindow.print();
  };

  if (loading) return <div className="p-10 text-center text-xl font-sans">Loading Dashboard...</div>;

  const totalCustomExpenses = expenses.reduce((sum, exp) => sum + exp.amount, 0);
  const totalMonthlyExpenses = rentDue + totalCustomExpenses;
  const totalTokensAccumulated = payments.reduce((sum, p) => sum + (p.tokensAwarded || 0), 0);
  const todayDate = new Date().toLocaleDateString('en-GB', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });

  const sortedRooms = [...hostelRooms].sort((a, b) => {
    const numA = parseInt(a.roomNumber) || 0;
    const numB = parseInt(b.roomNumber) || 0;
    return sortOrder === "asc" ? numA - numB : numB - numA;
  });

  return (
    <div className="min-h-screen bg-gray-50 flex font-sans">
      
      {/* SIDEBAR NAVIGATION */}
      <div className="w-64 bg-slate-900 text-white flex flex-col shadow-2xl z-20">
        <div className="p-6 border-b border-slate-700">
          <h1 className="text-xl font-bold tracking-wider text-blue-400">TOKEN RENTAL</h1>
          <p className="text-xs text-slate-400 mt-1">Tenant Portal</p>
        </div>
        
        <nav className="flex-1 p-4 space-y-2 overflow-y-auto">
          <button onClick={() => setActiveTab("overview")} className={`w-full text-left px-4 py-3 rounded-lg font-medium transition flex items-center gap-3 ${activeTab === "overview" ? "bg-blue-600 text-white shadow-md" : "text-slate-300 hover:bg-slate-800"}`}>
            🏠 System Overview
          </button>
          
          <button onClick={() => setActiveTab("my-room")} className={`w-full text-left px-4 py-3 rounded-lg font-medium transition flex items-center gap-3 ${activeTab === "my-room" ? "bg-blue-600 text-white shadow-md" : "text-slate-300 hover:bg-slate-800"}`}>
            🛏️ My Accommodation
          </button>
          
          <button onClick={() => setActiveTab("expenses")} className={`w-full text-left px-4 py-3 rounded-lg font-medium transition flex items-center gap-3 ${activeTab === "expenses" ? "bg-blue-600 text-white shadow-md" : "text-slate-300 hover:bg-slate-800"}`}>
            💰 Expenses & Tokens
          </button>

          <button onClick={() => setActiveTab("history")} className={`w-full text-left px-4 py-3 rounded-lg font-medium transition flex items-center gap-3 ${activeTab === "history" ? "bg-blue-600 text-white shadow-md" : "text-slate-300 hover:bg-slate-800"}`}>
            🧾 Payment History
          </button>

          <button onClick={() => setActiveTab("complaints")} className={`w-full text-left px-4 py-3 rounded-lg font-medium transition flex items-center gap-3 ${activeTab === "complaints" ? "bg-blue-600 text-white shadow-md" : "text-slate-300 hover:bg-slate-800"}`}>
            📢 Complaints
          </button>
          
          <button onClick={() => setActiveTab("exit")} className={`w-full text-left px-4 py-3 rounded-lg font-medium transition flex items-center gap-3 ${activeTab === "exit" ? "bg-blue-600 text-white shadow-md" : "text-slate-300 hover:bg-slate-800"}`}>
            🚪 Exit & Evaluate
          </button>
        </nav>

        <div className="p-4 border-t border-slate-700">
          <div className="bg-slate-800 p-3 rounded-lg mb-4 flex justify-between items-center">
            <span className="text-sm text-slate-300">Tokens</span>
            <span className="text-yellow-400 font-bold">🪙 {userData.tokenBalance || 0}</span>
          </div>
          <button onClick={logout} className="w-full bg-red-500 hover:bg-red-600 text-white py-2 rounded-lg font-medium transition">
            Logout
          </button>
        </div>
      </div>

      {/* MAIN CONTENT AREA */}
      <div className="flex-1 p-8 overflow-y-auto h-screen">
        
        <div className="flex justify-between items-center mb-8">
          <div>
            <h2 className="text-2xl font-bold text-slate-800 capitalize">
              {activeTab.replace("-", " ")}
            </h2>
            <p className="text-slate-500">Welcome back, {userData.name}</p>
          </div>
        </div>

        {roomData && activeTab !== "overview" && activeTab !== "complaints" && activeTab !== "exit" && (
          <div className="mb-6">
            <DueAlert dueDay={roomData.dueDay} hasPaid={hasPaidThisMonth} role="tenant" />
          </div>
        )}

        {/* TAB: OVERVIEW (Hostel Browser with Images) */}
        {activeTab === "overview" && (
          <div className="space-y-6">
            <div className="mb-6">
              <h3 className="text-xl font-bold text-slate-800">Available Hostels</h3>
              <p className="text-slate-500 text-sm">Browse and book your next accommodation.</p>
            </div>

            {!roomData && (
              <div className="bg-blue-50 border border-blue-200 p-4 rounded-xl text-blue-800 flex items-center gap-3 mb-6">
                <span className="text-2xl">👋</span>
                <div>
                  <p className="font-bold">Welcome to the system!</p>
                  <p className="text-sm">You don't have a room yet. Browse the hostels below and click "Book" to secure your space.</p>
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {allHostels.length === 0 ? (
                <p className="text-gray-500 italic">No hostels available right now.</p>
              ) : (
                allHostels.map(hostel => (
                  <div key={hostel.id} className="bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden hover:shadow-md transition">
                    
                    {/* HOSTEL IMAGE */}
                    {hostel.imageUrl && (
                      <div className="h-48 w-full overflow-hidden">
                        <img src={hostel.imageUrl} alt={hostel.name} className="w-full h-full object-cover" />
                      </div>
                    )}
                    
                    <div className="bg-gradient-to-r from-blue-600 to-blue-800 p-6 text-white relative">
                      <h3 className="text-2xl font-bold">{hostel.name}</h3>
                      <p className="text-blue-100 text-sm mt-1">📍 {hostel.address}</p>
                      <button 
                        onClick={() => handleExpandHostel(hostel.id)} 
                        className="mt-4 bg-white text-blue-700 px-4 py-2 rounded-lg text-sm font-bold shadow hover:bg-blue-50 transition"
                      >
                        {expandedHostel === hostel.id ? "Hide Available Rooms ▲" : "View Available Rooms ▼"}
                      </button>
                    </div>

                    {expandedHostel === hostel.id && (
                      <div className="p-4 bg-gray-50">
                        <div className="flex justify-between items-center mb-4">
                          <p className="text-sm text-gray-500 font-medium">
                            {isFetchingRooms ? "Loading..." : `Total Rooms: ${hostelRooms.length}`}
                          </p>
                          <select 
                            value={sortOrder} 
                            onChange={(e) => setSortOrder(e.target.value)}
                            className="text-sm p-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-1 focus:ring-blue-500 bg-white"
                          >
                            <option value="asc">Sort: Room No. (Ascending)</option>
                            <option value="desc">Sort: Room No. (Descending)</option>
                          </select>
                        </div>

                        {isFetchingRooms ? (
                          <p className="text-blue-600 text-sm font-medium animate-pulse">Loading rooms...</p>
                        ) : hostelRooms.length === 0 ? (
                          <p className="text-gray-500 text-sm italic">No rooms registered here yet.</p>
                        ) : (
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            {sortedRooms.map(room => {
                              const isFull = room.tenantIds.length >= room.capacity;
                              return (
                                <div key={room.id} className={`p-3 rounded-xl border ${isFull ? 'bg-red-50 border-red-100' : 'bg-white border-green-200 shadow-sm'}`}>
                                  <div className="flex justify-between items-center mb-2">
                                    <h4 className="font-bold text-slate-800">Room {room.roomNumber}</h4>
                                    <span className={`text-[10px] uppercase font-bold px-2 py-1 rounded-full ${isFull ? 'bg-red-200 text-red-800' : 'bg-green-200 text-green-800'}`}>
                                      {isFull ? "Full" : "Available"}
                                    </span>
                                  </div>
                                  <p className="text-xs text-slate-600 mb-1"><span className="font-semibold">Capacity:</span> {room.capacity} Beds</p>
                                  <p className="text-xs text-slate-600 mb-3"><span className="font-semibold">Rent:</span> KES {room.rentAmount}</p>
                                  <button 
                                    onClick={() => handleBookRoom(room)} 
                                    disabled={isFull || booking} 
                                    className={`w-full py-2 rounded-lg font-bold text-xs transition ${isFull ? 'bg-gray-200 text-gray-400 cursor-not-allowed' : 'bg-slate-800 hover:bg-black text-white'}`}
                                  >
                                    {isFull ? "Room Full" : booking ? "Booking..." : "Book Now"}
                                  </button>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        )}

        {/* TAB: MY ROOM (With Partial Payment Logic) */}
        {activeTab === "my-room" && (
          <div>
            {roomData ? (
              <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-8 max-w-2xl">
                <div className="flex justify-between items-start mb-6 border-b pb-4">
                  <div className="flex items-center gap-4">
                    <div className="bg-blue-100 p-4 rounded-full text-3xl">🛏️</div>
                    <div>
                      <h3 className="text-2xl font-bold text-slate-800">{hostelData?.name}</h3>
                      <p className="text-slate-500">Room {roomData.roomNumber}</p>
                    </div>
                  </div>
                  <div className="text-right">
                    <p className="text-sm font-semibold text-slate-500">{todayDate}</p>
                    <p className="text-lg font-bold text-yellow-600 mt-1">🪙 {totalTokensAccumulated} Total Tokens</p>
                  </div>
                </div>
                
                <div className="grid grid-cols-2 gap-4 mb-6">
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
                  <form onSubmit={handlePayRent} className="flex flex-col sm:flex-row gap-3">
                    <input 
                      type="number" 
                      placeholder="Enter amount (KES)" 
                      value={paymentAmount}
                      onChange={(e) => setPaymentAmount(e.target.value)}
                      className="flex-1 p-4 border border-gray-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500 font-bold"
                      max={remainingBalance}
                      required
                    />
                    <button type="submit" disabled={paying} className="bg-blue-600 hover:bg-blue-700 text-white px-8 py-4 rounded-xl font-bold text-lg transition shadow-lg">
                      {paying ? "Processing..." : "Pay Now"}
                    </button>
                  </form>
                ) : (
                  <div className="bg-green-500 text-white text-center py-4 rounded-xl font-bold text-lg shadow-lg">
                    ✓ Fully Paid for this month
                  </div>
                )}
              </div>
            ) : (
              <div className="bg-white p-10 rounded-2xl text-center">
                <p className="text-4xl mb-4">🏠</p>
                <h3 className="text-xl font-bold text-slate-800 mb-2">No Room Booked</h3>
                <p className="text-slate-500 mb-6">Go to the System Overview to browse and book a room.</p>
                <button onClick={() => setActiveTab("overview")} className="bg-blue-600 text-white px-6 py-2 rounded-lg font-bold">Browse Hostels</button>
              </div>
            )}
          </div>
        )}

        {/* TAB: EXPENSES */}
        {activeTab === "expenses" && (
          <div className="max-w-2xl bg-white rounded-2xl shadow-sm border border-gray-100 p-8">
            <h3 className="text-xl font-bold text-slate-800 mb-6">Expense Tracker</h3>
            
            <form onSubmit={handleAddExpense} className="flex gap-2 mb-8">
              <input type="text" placeholder="Expense Name (e.g. Wifi)" value={newExpenseName} onChange={(e) => setNewExpenseName(e.target.value)} className="flex-1 p-3 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500" required />
              <input type="number" placeholder="Amount (KES)" value={newExpenseAmount} onChange={(e) => setNewExpenseAmount(e.target.value)} className="w-32 p-3 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500" required />
              <button type="submit" className="bg-slate-800 text-white px-6 rounded-lg font-bold hover:bg-black transition">Add</button>
            </form>

            <div className="space-y-3 mb-8">
              <div className="flex justify-between items-center bg-blue-50 p-4 rounded-xl border border-blue-100">
                <span className="font-semibold text-blue-900">Base Rent</span>
                <span className="font-bold text-blue-900">KES {rentDue}</span>
              </div>

              {expenses.map((exp) => {
                const tokensNeeded = Math.ceil(exp.amount / TOKEN_TO_KES_RATE);
                return (
                  <div key={exp.id} className="flex justify-between items-center bg-gray-50 p-4 rounded-xl border border-gray-200">
                    <div>
                      <p className="font-semibold text-slate-800">{exp.name}</p>
                      <p className="text-xs text-slate-500">KES {exp.amount} • Needs {tokensNeeded} tokens</p>
                    </div>
                    <div className="flex gap-2">
                      <button onClick={() => handlePayExpenseWithTokens(exp)} className="bg-yellow-400 text-yellow-900 text-xs px-3 py-2 rounded-lg font-bold hover:bg-yellow-500 transition shadow-sm">
                        Pay with Tokens
                      </button>
                      <button onClick={() => handleRemoveExpense(exp.id)} className="text-red-400 hover:text-red-600 px-2 font-bold">✕</button>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="bg-slate-800 text-white p-6 rounded-xl flex justify-between items-center">
              <div>
                <p className="text-sm text-slate-300">Total Monthly Expenses</p>
                <p className="text-3xl font-bold">KES {totalMonthlyExpenses}</p>
              </div>
              <div className="text-right">
                <p className="text-sm text-yellow-400">Token Balance</p>
                <p className="text-2xl font-bold">🪙 {userData.tokenBalance || 0}</p>
              </div>
            </div>
          </div>
        )}

        {/* TAB: HISTORY */}
        {activeTab === "history" && (
          <div className="max-w-2xl bg-white rounded-2xl shadow-sm border border-gray-100 p-8">
            <h3 className="text-xl font-bold text-slate-800 mb-6">Payment History</h3>
            {payments.length === 0 ? (
              <p className="text-gray-500 italic text-center py-10">No payment records found.</p>
            ) : (
              <div className="space-y-4">
                {payments.map(p => (
                  <div key={p.id} className="flex justify-between items-center p-4 bg-gray-50 rounded-xl border border-gray-100">
                    <div>
                      <p className="font-bold text-slate-800">{p.month}</p>
                      <p className="text-xs text-green-600 font-semibold uppercase">{p.status}</p>
                    </div>
                    <div className="text-right flex items-center gap-6">
                      <div>
                        <p className="font-bold text-slate-800">KES {p.amount}</p>
                        <p className="text-xs text-slate-500">Earned {p.tokensAwarded} 🪙</p>
                      </div>
                      <button 
                        onClick={() => handlePrintReceipt(p)}
                        className="bg-white border border-gray-300 text-slate-700 text-xs font-bold px-3 py-2 rounded-lg shadow-sm hover:bg-gray-100 transition flex items-center gap-1"
                      >
                        🖨️ Print Receipt
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* TAB: COMPLAINTS */}
        {activeTab === "complaints" && (
          <div className="max-w-2xl bg-white rounded-2xl shadow-sm border border-gray-100 p-8">
            <h3 className="text-xl font-bold text-slate-800 mb-2">Send a Complaint</h3>
            <p className="text-gray-500 text-sm mb-6">Report an issue to your landlord. They will see this in their dashboard.</p>
            
            {roomData ? (
              <form onSubmit={handleSendComplaint}>
                <textarea 
                  rows="5"
                  placeholder="Describe your issue (e.g., leaking tap, broken door, noisy neighbors)..."
                  value={complaintText}
                  onChange={(e) => setComplaintText(e.target.value)}
                  className="w-full p-4 border border-gray-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500 mb-4"
                  required
                ></textarea>
                <button type="submit" className="bg-blue-600 hover:bg-blue-700 text-white px-6 py-3 rounded-xl font-bold transition shadow-md">
                  Send Complaint
                </button>
              </form>
            ) : (
              <div className="bg-gray-50 p-6 rounded-xl text-center text-gray-500">
                You must have an active room booking to send a complaint.
              </div>
            )}
          </div>
        )}

        {/* TAB: EXIT & EVALUATE */}
        {activeTab === "exit" && (
          <div className="max-w-2xl bg-white rounded-2xl shadow-sm border border-gray-100 p-8">
            <h3 className="text-xl font-bold text-slate-800 mb-2">Exit Room & Evaluate</h3>
            <p className="text-gray-500 text-sm mb-6">If you are moving out, please leave an evaluation of your stay. This will free up your bed for other students.</p>
            
            {roomData ? (
              <form onSubmit={handleExitRoom} className="space-y-6">
                <div>
                  <label className="block text-sm font-bold text-slate-700 mb-2">How would you rate your stay?</label>
                  <div className="flex gap-2">
                    {[1, 2, 3, 4, 5].map((star) => (
                      <button 
                        key={star} 
                        type="button" 
                        onClick={() => setRating(star)}
                        className={`text-4xl transition ${rating >= star ? "text-yellow-400" : "text-gray-300"}`}
                      >
                        ★
                      </button>
                    ))}
                  </div>
                </div>
                
                <div>
                  <label className="block text-sm font-bold text-slate-700 mb-2">Any feedback for the landlord?</label>
                  <textarea 
                    rows="4"
                    placeholder="What did you like? What could be improved?"
                    value={reviewText}
                    onChange={(e) => setReviewText(e.target.value)}
                    className="w-full p-4 border border-gray-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500"
                    required
                  ></textarea>
                </div>

                <button type="submit" className="w-full bg-red-600 hover:bg-red-700 text-white py-4 rounded-xl font-bold text-lg transition shadow-lg">
                  Submit Evaluation & Check Out
                </button>
              </form>
            ) : (
              <div className="bg-gray-50 p-6 rounded-xl text-center text-gray-500">
                You are not currently booked into a room.
              </div>
            )}
          </div>
        )}

      </div>
    </div>
  );
}