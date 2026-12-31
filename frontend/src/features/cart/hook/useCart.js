import { addItem, getCart, incrementCartItemApi, createCartOrder, verifyCartOrder, decrementCartItemApi, removeCartItemApi } from "../service/cart.api"
import { useDispatch } from "react-redux"
import { setCart } from "../state/cart.slice"


export const useCart = () => {

    const dispatch = useDispatch()

    async function handleAddItem({ productId, variantId }) {
        const data = await addItem({ productId, variantId })

        await handleGetCart()
        return data
    }

    async function handleDecrementCartItem(ids) {
        await decrementCartItemApi(ids)
        await handleGetCart()
    }

    async function handleRemoveCartItem(ids) {
        await removeCartItemApi(ids)
        await handleGetCart()
    }

    async function handleGetCart() {
        const data = await getCart()
        console.log(data)
        dispatch(setCart(data.cart))
    }

    async function handleIncrementCartItem({ productId, variantId }) {
        await incrementCartItemApi({ productId, variantId })
        await handleGetCart()
    }

    async function handleCreateCartOrder(address) {
        const data = await createCartOrder(address)
        return data.order
    }

    async function handleVerifyCartOrder({ razorpay_order_id, razorpay_payment_id, razorpay_signature }) {
        const data = await verifyCartOrder({ razorpay_order_id, razorpay_payment_id, razorpay_signature })
        return data.success
    }

    return { handleDecrementCartItem, handleRemoveCartItem, handleAddItem, handleGetCart, handleIncrementCartItem, handleCreateCartOrder, handleVerifyCartOrder }

}