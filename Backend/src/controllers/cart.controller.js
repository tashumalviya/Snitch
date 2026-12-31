import { Op } from "sequelize";
import { sequelize } from "../config/sequelize.js";
import {
    orderAddressModel,
    cartModel,
    cartItemModel,
    variantModel,
    productModel,
    paymentModel,
    paymentItemModel
} from "../models/index.js";
import { stockOfVariant } from "../dao/product.dao.js";
import { createOrder, refundPayment } from "../services/payment.service.js";
import { getCartDetails } from "../dao/cart.dao.js";
import { validatePaymentVerification } from "razorpay/dist/utils/razorpay-utils.js";
import { config } from "../config/config.js";


// Product + variant dono exist karte hain ya nahi (Mongo wale "variants._id" check jaisa)
const findProductVariant = (productId, variantId) => variantModel.findOne({
    where: { id: variantId, productId },
    include: [ { model: productModel, as: "product" } ]
})


export const addToCart = async (req, res) => {

    const { productId, variantId } = req.params
    const quantity = Number(req.body.quantity ?? 1)

    const variant = await findProductVariant(productId, variantId)

    if (!variant) {
        return res.status(404).json({
            message: "Product or variant not found",
            success: false
        })
    }

    const stock = await stockOfVariant(productId, variantId)

    const [ cart ] = await cartModel.findOrCreate({ where: { userId: req.user.id } })

    const existingItem = await cartItemModel.findOne({
        where: { cartId: cart.id, productId, variantId }
    })

    if (existingItem) {
        const quantityInCart = existingItem.quantity
        if (quantityInCart + quantity > stock) {
            return res.status(400).json({
                message: `Only ${stock} items left in stock. and you already have ${quantityInCart} items in your cart`,
                success: false
            })
        }

        await existingItem.increment("quantity", { by: quantity })

        return res.status(200).json({
            message: "Cart updated successfully",
            success: true
        })
    }

    if (quantity > stock) {
        return res.status(400).json({
            message: `Only ${stock} items left in stock`,
            success: false
        })
    }

    await cartItemModel.create({
        cartId: cart.id,
        productId,
        variantId,
        quantity,
        priceAmount: variant.product.priceAmount,
        priceCurrency: variant.product.priceCurrency
    })

    return res.status(200).json({
        message: "Product added to cart successfully",
        success: true
    })
}

export const getCart = async (req, res) => {
    const user = req.user

    let cart = await getCartDetails(user.id)

    if (!cart) {
        const [ emptyCart ] = await cartModel.findOrCreate({ where: { userId: user.id } })
        cart = { _id: emptyCart.id, user: user.id, items: [] }
    }

    return res.status(200).json({
        message: "Cart fetched successfully",
        success: true,
        cart
    })
}

export const incrementCartItemQuantity = async (req, res) => {
    const { productId, variantId } = req.params

    const variant = await findProductVariant(productId, variantId)

    if (!variant) {
        return res.status(404).json({
            message: "Product or variant not found",
            success: false
        })
    }

    const cart = await cartModel.findOne({ where: { userId: req.user.id } })

    if (!cart) {
        return res.status(404).json({
            message: "Cart not found",
            success: false
        })
    }

    const stock = await stockOfVariant(productId, variantId)

    const cartItem = await cartItemModel.findOne({
        where: { cartId: cart.id, productId, variantId }
    })

    const itemQuantityInCart = cartItem?.quantity || 0

    if (itemQuantityInCart + 1 > stock) {
        return res.status(400).json({
            message: `Only ${stock} items left in stock. and you already have ${itemQuantityInCart} items in your cart`,
            success: false
        })
    }

    if (cartItem) {
        await cartItem.increment("quantity", { by: 1 })
    }

    return res.status(200).json({
        message: "Cart item quantity incremented successfully",
        success: true
    })
}

export const createOrderController = async (req, res) => {


    const address = {}
    for (const key of [ "fullName", "phone", "line1", "city", "state", "pincode" ]) {
        address[ key ] = String(req.body?.address?.[ key ] ?? "").trim()
        if (!address[ key ]) return res.status(400).json({ message: "Please fill the full address", success: false })
    }
    if (!/^[6-9]\d{9}$/.test(address.phone) || !/^\d{6}$/.test(address.pincode)) {
        return res.status(400).json({ message: "Enter a valid 10 digit phone and 6 digit pincode", success: false })
    }

    const cart = await getCartDetails(req.user.id)

    if (!cart) {
        return res.status(400).json({
            message: "Cart is empty",
            success: false
        })
    }

    for (const item of cart.items) {
        if (item.quantity > item.product.variants.stock) {
            return res.status(400).json({ message: `Only ${item.product.variants.stock} left for ${item.product.title}`, success: false })
        }
    }

    if (cart.items.some(item => item.product.variants.price.currency !== cart.currency)) {
        return res.status(400).json({ message: "Please checkout items of one currency at a time", success: false })
    }

    const order = await createOrder({ amount: cart.totalPrice, currency: cart.currency })

    await paymentModel.create({
        userId: req.user.id,
        razorpayOrderId: order.id,
        priceAmount: cart.totalPrice,
        priceCurrency: cart.currency,
        address,
        orderItems: cart.items.map(item => ({
            title: item.product.title,
            productId: item.product._id,
            variantId: item.variant,
            quantity: item.quantity,
            images: item.product.variants.images || item.product.images,
            description: item.product.description,
            priceAmount: item.product.variants.price.amount || item.product.price.amount,
            priceCurrency: item.product.variants.price.currency || item.product.price.currency
        }))
    }, {
        include: [
            { model: paymentItemModel, as: "orderItems" },
            { model: orderAddressModel, as: "address" }
        ]
    })

    return res.status(200).json({
        message: "Order created successfully",
        success: true,
        order
    })
}

export const verifyOrderController = async (req, res) => {
    const {
        razorpay_order_id,
        razorpay_payment_id,
        razorpay_signature
    } = req.body

    const payment = await paymentModel.findOne({
        where: {
            razorpayOrderId: razorpay_order_id,
            userId: req.user.id,
            status: "pending"
        }
    })

    if (!payment) {
        return res.status(400).json({
            message: "Payment not found",
            success: false
        })
    }

    const isPaymentValid = validatePaymentVerification({
        order_id: razorpay_order_id,
        payment_id: razorpay_payment_id,
    }, razorpay_signature, config.RAZORPAY_KEY_SECRET)

    if (!isPaymentValid) {
        payment.status = "failed"
        await payment.save()

        return res.status(400).json({
            message: "Payment verification failed",
            success: false
        })
    }

    try {
        await sequelize.transaction(async (transaction) => {
            const [ claimed ] = await paymentModel.update({
                status: "paid",
                razorpayPaymentId: razorpay_payment_id,
                razorpaySignature: razorpay_signature
            }, { where: { id: payment.id, status: "pending" }, transaction })

            if (!claimed) return

            const items = await paymentItemModel.findAll({ where: { paymentId: payment.id }, transaction })
            const cart = await cartModel.findOne({ where: { userId: payment.userId }, transaction })

            for (const item of items) {
                const [ updated ] = await variantModel.update(
                    { stock: sequelize.literal(`stock - ${Number(item.quantity)}`) },
                    { where: { id: item.variantId, stock: { [ Op.gte ]: item.quantity } }, transaction }
                )
                if (!updated) throw new Error("OUT_OF_STOCK")

                if (cart) {
                    await cartItemModel.destroy({ where: { cartId: cart.id, variantId: item.variantId }, transaction })
                }
            }
        })
    } catch (error) {
        if (error.message !== "OUT_OF_STOCK") throw error

        await refundPayment(razorpay_payment_id)
        await payment.update({ status: "failed", razorpayPaymentId: razorpay_payment_id })

        return res.status(409).json({ message: "Item went out of stock. Your payment is being refunded.", success: false })
    }

    return res.status(200).json({
        message: "Payment verified successfully",
        success: true
    })
}

const findOwnCartItem = async (req) => {
    const { productId, variantId } = req.params
    const cart = await cartModel.findOne({ where: { userId: req.user.id } })
    if (!cart) return null
    return cartItemModel.findOne({ where: { cartId: cart.id, productId, variantId } })
}

export const decrementCartItemQuantity = async (req, res) => {
    const item = await findOwnCartItem(req)
    if (!item) return res.status(404).json({ message: "Item not found", success: false })

    if (item.quantity > 1) await item.decrement("quantity", { by: 1 })

    return res.status(200).json({ message: "Quantity updated", success: true })
}

export const removeCartItem = async (req, res) => {
    const item = await findOwnCartItem(req)
    if (!item) return res.status(404).json({ message: "Item not found", success: false })

    await item.destroy()

    return res.status(200).json({ message: "Item removed", success: true })
}

export const getMyOrders = async (req, res) => {
    const orders = await paymentModel.findAll({
        where: { userId: req.user.id, status: { [ Op.ne ]: "pending" } },
        attributes: [ "id", "status", "priceAmount", "priceCurrency", "createdAt" ],
        include: [
            { model: paymentItemModel, as: "orderItems" },
            { model: orderAddressModel, as: "address" }
        ],
        order: [ [ "createdAt", "DESC" ] ]
    })

    return res.status(200).json({ success: true, orders })
}