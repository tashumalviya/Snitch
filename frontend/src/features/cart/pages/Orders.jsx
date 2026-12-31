import React, { useEffect, useState } from 'react'
import { getMyOrders } from '../service/cart.api'

const Orders = () => {
    const [ orders, setOrders ] = useState(null)
    const [ error, setError ] = useState('')

    useEffect(() => {
        getMyOrders()
            .then(data => setOrders(data.orders))
            .catch(() => setError('Could not load orders. Please refresh.'))
    }, [])

    if (error || !orders) return <p className="py-24 text-center text-sm">{error || 'Loading orders...'}</p>

    return (
        <main className="max-w-3xl mx-auto px-6 py-12" style={{ color: '#1b1c1a' }}>
            <h1 className="text-3xl mb-8" style={{ fontFamily: "'Cormorant Garamond', serif" }}>My Orders</h1>
            {orders.length === 0 && <p className="text-sm">No orders yet.</p>}
            {orders.map(order => (
                <section key={order.id} className="mb-6 p-6" style={{ backgroundColor: '#f5f3f0' }}>
                    <p className="text-xs uppercase mb-3">
                        {new Date(order.createdAt).toLocaleDateString('en-IN')} · {order.status === 'paid' ? 'Paid' : 'Failed'} · {order.priceCurrency} {order.priceAmount}
                    </p>
                    {order.orderItems.map(item => (
                        <p key={item.id} className="text-sm">{item.title} × {item.quantity}</p>
                    ))}
                    {order.address && (
                        <p className="text-xs mt-3">
                            {order.address.fullName}, {order.address.line1}, {order.address.city}, {order.address.state} {order.address.pincode}
                        </p>
                    )}
                </section>
            ))}
        </main>
    )
}

export default Orders