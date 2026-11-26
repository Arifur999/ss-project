import React, { useState, useEffect, useMemo, useRef } from 'react'
import { PlusIcon as Plus, FloppyDiskIcon as Save, MagnifyingGlassIcon as Search, PrinterIcon as Printer, PencilSimpleIcon as Pencil, TrashIcon as Trash2, ImageIcon as Image, FunnelIcon as Filter, TruckIcon as Truck, CaretDownIcon as ChevronDown, CaretUpIcon as ChevronUp, CalendarBlankIcon as Calendar, ClipboardIcon as Clipboard, EyeIcon as Eye, EyeSlashIcon as EyeOff, TagIcon as Tag } from '@phosphor-icons/react'
import TableScroller from '../components/TableScroller'
import { supabase } from '../lib/supabase'
import { formatDate, generateInvoiceNo, roundTaka, todayISO } from '../lib/utils'
import { amountInWords } from '../lib/amountWords'
import PageHeader from '../components/PageHeader'
import Modal from '../components/Modal'
import { confirmAction } from '../components/ConfirmDialog'
import toast from 'react-hot-toast'
import SearchableSelect from '../components/SearchableSelect'
import { useAuth } from '../context/AuthContext'
import { useReactToPrint } from 'react-to-print'
import { useLang } from '../context/LanguageContext'
import { useLocation, useNavigate } from 'react-router-dom'
import { useProgressiveRows } from '../lib/useProgressiveRows'
import { saleProductRows, saleProductTotals } from '../lib/saleDelivery'
import { addRecycleItem } from '../lib/recycleBin'
import { customerCurrentDue, saleDue } from './customers/customerDashboardData'
import { createOpeningStockBatch, recalculateFifoSaleCosts, releaseFifoForSaleItem, setManualCostForSaleItem } from '../lib/fifoInventory'
import { addSaleDelivery, createCustomerPayment, createSale as createSaleRequest, deleteSale as deleteSaleRequest, deleteSaleDelivery, setManualSaleItemCost, updateSale as updateSaleRequest } from '../services/sale.services'
import { sendSms } from '../services/sms.services'
import { canSendSms, smsFailureMessage } from '../lib/smsPermission'
import { buildInvoiceSms, segmentsFor } from '../lib/smsTemplates'
import { NoValue, ZeroAmount } from '../components/CellValue'
import { DUPLICATE_PHONE_MESSAGE, INVALID_PHONE_MESSAGE, isValidBdPhone } from '../lib/phone'
import { phoneBelongsToAnotherCustomer } from '../lib/customerPhone'
import { actualDp } from '../lib/purchaseAmounts'
import { useSearchParams } from 'react-router-dom'
import { deleteDraft, getDraft, saveDraft as saveDraftRequest, updateDraft } from '../services/draft.services'
import { SALE_DRAFT_VERSION, STALE_DRAFT_MESSAGE, isSaleDraftPayload } from '../lib/draftPayload'
import { ApiError } from '../lib/httpClient'

const smsInvoiceKey = 'sales_sms_invoice_v1'

interface SaleItem {
  product_id: string
  product_code: string
  product_name: string
  selling_price: number
  discount_amount: number
  discount_pct: number
  /**
   * Whether the discount box is being typed in taka or in percent.
   *
   * An input mode, not a fact about the sale: discount_amount stays the money
   * charged either way, and this never reaches the server - the payload names
   * its fields one by one.
   */
  discount_mode?: 'amount' | 'pct'
  actual_price: number
  qty: number
  total_amount: number
  cost_price: number
  delivery_status: 'delivered' | 'undelivered'
  image_url?: string | null
}

type PaymentRow = {
  id: string
  account_id: string
  account_name: string
  amount: number
}

type QuickCustomerValidationErrors = Partial<Record<'name' | 'phone', string>>

type LedgerDateFilter = 'all' | 'today' | 'yesterday' | 'month' | 'year' | 'custom'

const REQUIRED_FIELD_MESSAGE = 'This field is required!'
const productListCacheKey = 'product_list_cache_v1'

function readProductListCache() {
  if (typeof window === 'undefined') return []
  try {
    const cached = JSON.parse(window.localStorage.getItem(productListCacheKey) || '[]')
    if (!Array.isArray(cached)) return []
    return cached
      .map((row: any) => ({
        id: row.id,
        product_code: row.product_code || '',
        name: row.name || '',
        selling_price: Number(row.selling_price || 0),
        cost_price: Number(row.cost_price || 0),
        image_url: row.image_url || null,
        discount: Number(row.discount || 0),
        opening_qty: Number(row.opening_qty || 0),
      }))
      .filter((row: any) => row.id && row.product_code && row.name)
  } catch {
    return []
  }
}

function productsForPicker(databaseProducts: any[] | null | undefined) {
  const rows = databaseProducts || []
  if (rows.length > 0) return rows
  return readProductListCache()
}

function isUuid(value: string) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)
}

function dbProductId(value: string) {
  return isUuid(value) ? value : null
}

export default function Sales() {
  const { lang, t, formatCurr, formatNum } = useLang()
  const location = useLocation()
  // Switching view by navigating, not by flipping state alone: /sales and
  // /sales/ledger render this same page, so changing only the state left the
  // address bar - and with it the highlighted sidebar item - on whichever one
  // you arrived at. Saving an invoice showed the ledger while the sidebar
  // still pointed at New Sales Entry. Going through the router also makes Back
  // and a refresh land where the screen says you are.
  const navigate = useNavigate()
  const [sales, setSales] = useState<any[]>([])
  const [products, setProducts] = useState<any[]>([])
  const [customers, setCustomers] = useState<any[]>([])
  const [accounts, setAccounts] = useState<any[]>([])
  const [suppliers, setSuppliers] = useState<any[]>([])
  const [business, setBusiness] = useState<any>(null)
  const [profilesMap, setProfilesMap] = useState<Record<string, any>>({})
  const [customerPayments, setCustomerPayments] = useState<any[]>([])
  const [customerDueById, setCustomerDueById] = useState<Record<string, number>>({})
  const [customerDueLoading, setCustomerDueLoading] = useState(false)
  const [inventoryMap, setInventoryMap] = useState<Record<string, number>>({})

  // View modes: 'create' for new invoice, 'history' for past sales list
  const [viewMode, setViewMode] = useState<'create' | 'history'>(() =>
    location.pathname === '/sales/ledger' ? 'history' : 'create'
  )
  const [showLedgerFinancials, setShowLedgerFinancials] = useState(false)
  
  // Modal states
  const [showInvoice, setShowInvoice] = useState(false)
  const [showQuickAddCustomer, setShowQuickAddCustomer] = useState(false)
  const [showQuickAddProduct, setShowQuickAddProduct] = useState(false)
  // Text a customer copy of the invoice to their phone after saving. Remembered
  // per browser so the owner does not have to switch it on for every sale.
  const [smsInvoice, setSmsInvoice] = useState(() => localStorage.getItem(smsInvoiceKey) === '1')
  const [showDeliveryModal, setShowDeliveryModal] = useState(false)
  const [selectedSale, setSelectedSale] = useState<any>(null)
  const [expandedSaleId, setExpandedSaleId] = useState<string | null>(null)
  const [deliveryItem, setDeliveryItem] = useState<any>(null)
  const [deliveryForm, setDeliveryForm] = useState({
    delivery_date: todayISO(),
    delivered_by: '',
    delivered_qty: 1,
    notes: ''
  })
  
  // Editing states
  const [editingSale, setEditingSale] = useState<any>(null)
  
  // Search states
  const [search, setSearch] = useState('') // For history search
  const [deliveryFilter, setDeliveryFilter] = useState<'all' | 'pending' | 'partial' | 'delivered'>('all')
  /** Invoice by invoice, or line by line. The design's two ledger views. */
  const [ledgerView, setLedgerView] = useState<'invoice' | 'product'>('invoice')
  const [ledgerDateFilter, setLedgerDateFilter] = useState<LedgerDateFilter>('all')
  const [customDateFrom, setCustomDateFrom] = useState('')
  const [customDateTo, setCustomDateTo] = useState('')
  const [productSearch, setProductSearch] = useState('') // For product selection search
  const [customerSearch, setCustomerSearch] = useState('')
  const [showCustomerSuggestions, setShowCustomerSuggestions] = useState(false)
  const [categoryFilter, setCategoryFilter] = useState('')
  const [showProductSort, setShowProductSort] = useState(false)
  
  // Auth state
  const { user, profile, touchOwnerActivity } = useAuth()
  const invoiceRef = useRef<HTMLDivElement>(null)

  // Invoice creation state
  const emptyItem = (): SaleItem => ({
    product_id: '',
    product_code: '',
    product_name: '',
    selling_price: 0,
    discount_amount: 0,
    discount_pct: 0,
    actual_price: 0,
    qty: 1,
    total_amount: 0,
    cost_price: 0,
    delivery_status: 'undelivered'
  })

  const [form, setForm] = useState({
    invoice_no: generateInvoiceNo(),
    date: todayISO(),
    customer_id: '',
    customer_name: '',
    customer_phone: '',
    customer_address: '',
    account_id: '',
    account_name: '',
    notes: ''
  })
  
  const [items, setItems] = useState<SaleItem[]>([emptyItem()])
  const [paymentRows, setPaymentRows] = useState<PaymentRow[]>([emptyPaymentRow()])
  // How much of the customer's OLD outstanding they are settling on this
  // invoice. It is added to the payable total so one payment can cover both,
  // but it is never billed as goods - see save(), which books it as a customer
  // payment against the previous dues instead.
  // Set while this form stands in for a parked draft, so saving again overwrites
  // it rather than parking a second copy, and saving the sale knows what to clear.
  const [draftId, setDraftId] = useState<string | null>(null)
  const [savingDraft, setSavingDraft] = useState(false)
  const [quickCustomerForm, setQuickCustomerForm] = useState({ name: '', phone: '', address: '' })
  const [quickCustomerErrors, setQuickCustomerErrors] = useState<QuickCustomerValidationErrors>({})
  const [quickProductForm, setQuickProductForm] = useState({
    product_code: '',
    name: '',
    image_url: '',
    category: '',
    supplier_id: '',
    cost_price: 0,
    dp_discount: 0,
    selling_price: 0,
    mrp_discount: 0,
    opening_qty: 0,
    size: '',
    weight: '',
  })

  function emptyPaymentRow(): PaymentRow {
    return { id: `${Date.now()}-${Math.random().toString(36).slice(2)}`, account_id: '', account_name: '', amount: 0 }
  }
  const deliveryFallbackKey = 'sales_delivery_fallback_v1'
  const costFallbackKey = 'sales_item_cost_fallback_v1'
  const salePaymentsFallbackKey = 'sales_split_payment_fallback_v1'

  const [searchParams] = useSearchParams()

  // Opening a draft is a one-shot: the id arrives on the query string and is
  // stripped straight away. Leaving it there would reopen the draft on every
  // refresh - including after it had been published and deleted, so a
  // successful sale would be met with "Draft not found".
  useEffect(() => {
    const id = searchParams.get('draft')
    if (!id) return
    navigate('/sales', { replace: true })
    void openDraft(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams])

  useEffect(() => {
    loadAll()
    const channel = supabase
      .channel('sales-ledger-account-links')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'accounts' }, loadAll)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'sales' }, loadAll)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'sale_payments' }, loadAll)
      .subscribe()

    return () => { supabase.removeChannel(channel) }
  }, [])

  useEffect(() => {
    setViewMode(location.pathname === '/sales/ledger' ? 'history' : 'create')
    // /sales and /sales/ledger are the same component, so React re-renders it
    // rather than building it again and nothing resets by itself. Leaving for
    // the ledger and coming back used to show the picker still filtered by
    // whatever was typed before. The form itself is deliberately left alone -
    // a half-written invoice must survive a look at the ledger.
    setProductSearch('')
  }, [location.pathname])

  useEffect(() => {
    if (!form.customer_id) {
      setCustomerDueLoading(false)
      return
    }

    let cancelled = false

    async function loadSelectedCustomerDue() {
      const customerId = form.customer_id
      setCustomerDueById(prev => ({
        ...prev,
        [customerId]: calculateCustomerPreviousDue(customerId)
      }))
      setCustomerDueLoading(true)

      try {
        const [salesRes, paymentsRes, customerRes] = await Promise.all([
          supabase
            .from('sales')
            .select('id, invoice_no, customer_id, net_amount, paid_amount, due_amount')
            .eq('customer_id', customerId)
            .eq('status', 'completed'),
          supabase
            .from('customer_payments')
            .select('customer_id, amount')
            .eq('customer_id', customerId),
          supabase
            .from('customers')
            .select('id, opening_due')
            .eq('id', customerId)
            .maybeSingle(),
        ])

        if (salesRes.error) throw salesRes.error
        if (paymentsRes.error) throw paymentsRes.error
        if (customerRes.error) throw customerRes.error

        const customer = customers.find(c => c.id === customerId)
        const selectedCustomer = {
          ...customer,
          opening_due: customerRes.data?.opening_due ?? customer?.opening_due ?? 0,
        }
        const freshDue = calculateCustomerPreviousDue(
          customerId,
          selectedCustomer,
          salesRes.data || [],
          paymentsRes.data || []
        )

        if (!cancelled) {
          setCustomerDueById(prev => ({ ...prev, [customerId]: freshDue }))
        }
      } catch (err: any) {
        if (!cancelled) {
          toast.error(err.message || 'Failed to load customer previous due')
        }
      } finally {
        if (!cancelled) setCustomerDueLoading(false)
      }
    }

    loadSelectedCustomerDue()

    return () => {
      cancelled = true
    }
  }, [form.customer_id, editingSale?.id])

  async function loadAll() {
    try {
      await recalculateFifoSaleCosts(user?.id, { skipSaleItemIds: Object.keys(readStorageMap(costFallbackKey)) })

      const [salRes, proRes, custRes, accRes, bizRes, invRes, profileRes, customerPayRes, supplierRes] = await Promise.all([
        supabase
          .from('sales')
          .select('*, sale_items(*)')
          .eq('status', 'completed')
          .order('date', { ascending: false })
          .order('created_at', { ascending: false })
          .limit(100),
        supabase.from('products').select('id, product_code, name, selling_price, cost_price, dp_discount, discount, image_url').eq('is_active', true),
        supabase
          .from('customers')
          .select('id, name, phone, address, opening_due, created_at')
          .order('created_at', { ascending: false })
          .order('id', { ascending: false }),
        supabase.from('accounts').select('*').eq('is_active', true).order('sort_order'),
        supabase.from('business_settings').select('*').maybeSingle(),
        supabase.from('inventory').select('product_id, available_qty').is('branch_id', null),
        supabase.from('profiles').select('id, full_name, phone, role'),
        supabase.from('customer_payments').select('customer_id, amount, date, created_at'),
        supabase.from('suppliers').select('id, name, company_name').eq('is_active', true).order('company_name'),
      ])

      if (salRes.error) throw salRes.error

      resolveSaleAccountIds(salRes.data || [], accRes.data || [])
      const salesWithPayments = await attachSalePayments(salRes.data || [], accRes.data || [])
      const pickerProducts = productsForPicker(proRes.data)
      setSales(sortLatestSalesFirst(await attachSaleDeliveries(salesWithPayments)))
      setProducts(pickerProducts)
      setCustomers(custRes.data || [])
      setAccounts(accRes.data || [])
      setSuppliers(supplierRes.data || [])
      setBusiness(bizRes.data)
      setProfilesMap(Object.fromEntries((profileRes.data || []).map((p: any) => [p.id, p])))
      setCustomerPayments(customerPayRes.data || [])

      const invMap: Record<string, number> = {}
      for (const inv of invRes.data || []) {
        invMap[inv.product_id] = inv.available_qty || 0
      }
      for (const product of pickerProducts) {
        if (invMap[product.id] == null) invMap[product.id] = Number(product.opening_qty || 0)
      }
      setInventoryMap(invMap)
    } catch (err: any) {
      toast.error('Failed to load initial data')
      console.error(err)
    }
  }

  function saleSortTime(sale: any) {
    const raw = sale.created_at || sale.date
    const time = raw ? new Date(raw).getTime() : 0
    return Number.isNaN(time) ? 0 : time
  }

  function sortLatestSalesFirst(salesList: any[]) {
    return [...salesList].sort((a, b) =>
      saleSortTime(b) - saleSortTime(a) ||
      String(b.invoice_no || '').localeCompare(String(a.invoice_no || ''))
    )
  }

  function normalizeAccountName(value: string) {
    return safeText(value).toLowerCase().replace(/\s+/g, ' ').trim()
  }

  function accountNameById(accountId?: string, accountList: any[] = accounts) {
    if (!accountId) return ''
    return safeText(accountList.find(account => account.id === accountId)?.name)
  }

  function accountIdByName(accountName?: string, accountList: any[] = accounts) {
    const normalized = normalizeAccountName(accountName || '')
    if (!normalized) return ''
    return accountList.find(account => normalizeAccountName(account.name) === normalized)?.id || ''
  }

  function hydratePaymentAccount(payment: any, accountList: any[] = accounts) {
    const accountId = payment.account_id || accountIdByName(payment.account_name, accountList)
    return {
      ...payment,
      account_id: accountId,
      account_name: accountNameById(accountId, accountList) || safeText(payment.account_name),
    }
  }

  // Rows written before account_id existed carry the account as text. The
  // database has since been backfilled once
  // (20260809130000_backfill_sale_account_ids), so this only resolves the name
  // in memory for anything that migration could not pair up.
  //
  // It used to PATCH every such row on every page load. Those writes cleared
  // the read cache as they landed, so the payment and delivery fetches that
  // came next re-downloaded the whole sales ledger - the page paid for its own
  // migration, every single time it opened.
  function resolveSaleAccountIds(salesList: any[], accountList: any[]) {
    salesList
      .filter(sale => !sale.account_id && sale.account_name)
      .forEach(sale => {
        const accountId = accountIdByName(sale.account_name, accountList)
        if (accountId) sale.account_id = accountId
      })
  }

  function resolveSalePaymentAccountIds(paymentsList: any[], accountList: any[]) {
    paymentsList
      .filter(payment => !payment.account_id && payment.account_name)
      .forEach(payment => {
        const accountId = accountIdByName(payment.account_name, accountList)
        if (accountId) payment.account_id = accountId
      })
  }

  async function attachSalePayments(salesList: any[], accountList: any[] = accounts) {
    const saleIds = salesList.map(sale => sale.id).filter(Boolean)
    if (saleIds.length === 0) return salesList
    const fallbackPayments = readStorageMap(salePaymentsFallbackKey)

    const { data, error } = await supabase
      .from('sale_payments')
      .select('*')
      .in('sale_id', saleIds)

    if (error) {
      console.warn('Sale split payments could not be loaded', error)
      return mergeSalePayments(salesList, {}, fallbackPayments, accountList)
    }

    resolveSalePaymentAccountIds(data || [], accountList)

    const paymentsBySale = (data || []).reduce((map: Record<string, any[]>, payment: any) => {
      if (!payment.sale_id) return map
      map[payment.sale_id] = [...(map[payment.sale_id] || []), payment]
      return map
    }, {})

    return mergeSalePayments(salesList, paymentsBySale, fallbackPayments, accountList)
  }

  function mergeSalePayments(salesList: any[], paymentsBySale: Record<string, any[]>, fallbackPayments: Record<string, any>, accountList: any[] = accounts) {
    return salesList.map(sale => ({
      ...sale,
      sale_payments: paymentsBySale[sale.id]?.length
        ? paymentsBySale[sale.id].map(payment => hydratePaymentAccount(payment, accountList))
        : salePaymentFallbackRows(fallbackPayments, sale.id).map(payment => hydratePaymentAccount(payment, accountList))
    }))
  }

  async function attachSaleDeliveries(salesList: any[]) {
    const saleIds = salesList.map(sale => sale.id).filter(Boolean)
    if (saleIds.length === 0) return salesList

    const fallbackDeliveries = readStorageMap(deliveryFallbackKey)
    const fallbackCosts = readStorageMap(costFallbackKey)

    const { data: deliveries, error } = await supabase
      .from('sale_deliveries')
      .select('*')
      .in('sale_id', saleIds)

    if (error) {
      if (isSaleDeliveriesMissing(error)) return mergeSaleItemFallbacks(salesList, {}, fallbackDeliveries, fallbackCosts)
      throw error
    }

    const deliveriesByItem = (deliveries || []).reduce((map: Record<string, any[]>, delivery: any) => {
      if (!delivery.sale_item_id) return map
      map[delivery.sale_item_id] = [...(map[delivery.sale_item_id] || []), delivery]
      return map
    }, {})

    return mergeSaleItemFallbacks(salesList, deliveriesByItem, fallbackDeliveries, fallbackCosts)
  }

  function readStorageMap(key: string) {
    try {
      return JSON.parse(localStorage.getItem(key) || '{}')
    } catch {
      return {}
    }
  }

  function writeStorageMap(key: string, nextMap: Record<string, any>) {
    localStorage.setItem(key, JSON.stringify(nextMap))
  }

  function saveStorageValue(key: string, itemId: string, value: any) {
    if (!itemId) return
    const current = readStorageMap(key)
    writeStorageMap(key, { ...current, [itemId]: value })
  }

  function saveStorageRows(key: string, itemId: string, rows: any[]) {
    if (!itemId) return
    const current = readStorageMap(key)
    writeStorageMap(key, { ...current, [itemId]: rows })
  }

  function salePaymentFallbackRows(fallbackPayments: Record<string, any>, saleId: string) {
    const value = fallbackPayments[saleId]
    if (!value) return []
    return Array.isArray(value) ? value : [value]
  }

  function deliveryFallbackRows(fallbackDeliveries: Record<string, any>, itemId: string) {
    const value = fallbackDeliveries[itemId]
    if (!value) return []
    return Array.isArray(value) ? value : [value]
  }

  function saveDeliveryFallback(itemId: string, delivery: any) {
    if (!itemId) return
    const current = readStorageMap(deliveryFallbackKey)
    const existing = deliveryFallbackRows(current, itemId)
    const nextRows = [...existing.filter((row: any) => row.id !== delivery.id), delivery]
    writeStorageMap(deliveryFallbackKey, { ...current, [itemId]: nextRows })
  }

  function mergeSaleItemFallbacks(
    salesList: any[],
    deliveriesByItem: Record<string, any[]>,
    fallbackDeliveries: Record<string, any>,
    fallbackCosts: Record<string, number>
  ) {
    return salesList.map(sale => ({
      ...sale,
      sale_items: (sale.sale_items || []).map((item: any) => ({
        ...item,
        cost_price: Number(item.cost_price || 0) || Number(fallbackCosts[item.id] || 0),
        sale_deliveries: deliveriesByItem[item.id]?.length
          ? deliveriesByItem[item.id]
          : deliveryFallbackRows(fallbackDeliveries, item.id)
      }))
    }))
  }

  /**
   * What a unit of this product actually costs us.
   *
   * cost_price is the LIST DP; the discount that was negotiated on it lives in
   * dp_discount (older rows call it discount). Sending the list rate as the
   * cost made the Sales Ledger's Purchase Amount read Tk 11,400 on goods
   * bought at Tk 10,260, and shrank the profit by the difference.
   *
   * This is the fallback for a line with no stock behind it - a preorder.
   * Anything sold out of real stock is costed server-side from its FIFO batch.
   */
  function productUnitCost(product: any) {
    return actualDp(product?.cost_price, product?.dp_discount ?? product?.discount ?? 0)
  }

  function addProductToCart(product: any) {
    const existingIndex = items.findIndex(item => item.product_id === product.id)
    if (existingIndex > -1) {
      const newItems = [...items]
      newItems[existingIndex].qty += 1
      const item = newItems[existingIndex]
      item.total_amount = item.actual_price * item.qty
      setItems(newItems)
      toast.success(`${product.name} quantity increased`)
    } else {
      const productName = String(product.name || product.product_code || 'Manual Item').trim()
      const newItem: SaleItem = {
        product_id: product.id,
        product_code: product.product_code,
        product_name: productName,
        selling_price: Number(product.selling_price || 0),
        discount_amount: 0,
        discount_pct: 0,
        actual_price: Number(product.selling_price || 0),
        qty: 1,
        total_amount: Number(product.selling_price || 0),
        cost_price: productUnitCost(product),
        delivery_status: 'delivered',
        image_url: product.image_url
      }
      if (items.length === 1 && !items[0].product_name) {
        setItems([newItem])
      } else {
        setItems([...items, newItem])
      }
      toast.success(`Added ${productName} to invoice`)
    }
  }

  function updateItem(idx: number, field: string, value: any) {
    const newItems = [...items]
    newItems[idx] = { ...newItems[idx], [field]: value }
    
    if (field === 'product_name') {
      const p = products.find(p => p.name.toLowerCase() === String(value).trim().toLowerCase())
      newItems[idx].product_id = p?.id || ''
      newItems[idx].product_code = p?.product_code || ''
      newItems[idx].cost_price = p ? productUnitCost(p) : 0
      if (p) {
        newItems[idx].selling_price = Number(p.selling_price || 0)
        newItems[idx].image_url = p.image_url
        newItems[idx].delivery_status = 'delivered'
      }
    }
    
    const item = newItems[idx]

    // A percent typed in the box becomes money here, once, so everything
    // downstream keeps reading one field. 10% of Tk 12,000 is stored as
    // Tk 1,200 - the figure the invoice prints and the reports read back.
    if (field === 'discount_input') {
      const typed = Math.max(0, Number(value) || 0)
      item.discount_amount = item.discount_mode === 'pct'
        ? roundTaka((roundTaka(item.selling_price) * Math.min(typed, 100)) / 100)
        : typed
    }

    // Money to the whole taka before it is stored on the row: what is saved
    // here is what the invoice prints and what every report reads back, so a
    // paisa typed into the price would otherwise travel all the way through.
    // discount_pct is a percentage, not money, and keeps its decimals.
    item.discount_amount = Math.min(Math.max(0, roundTaka(item.discount_amount)), Math.max(0, roundTaka(item.selling_price)))
    item.discount_pct = item.selling_price > 0 ? (item.discount_amount / item.selling_price) * 100 : 0
    item.actual_price = Math.max(0, roundTaka(item.selling_price) - item.discount_amount)
    item.total_amount = roundTaka(item.actual_price * item.qty)
    setItems(newItems)
  }

  /**
   * What the discount box shows, in the unit its switch is set to.
   *
   * In percent mode it is derived from the money rather than kept alongside it,
   * so switching units never creates a second source of truth - and rounded,
   * because 1200/12000 can come back as 9.999999999999998.
   */
  function discountBoxValue(item: SaleItem) {
    if (item.discount_mode !== 'pct') return item.discount_amount || ''
    if (!item.discount_amount || !item.selling_price) return ''
    return Math.round((item.discount_amount / item.selling_price) * 1000) / 10
  }

  function clearCart() {
    setItems([])
    toast.success('Cart cleared')
  }

  function openQuickAddCustomer() {
    setQuickCustomerForm({ name: '', phone: '', address: '' })
    setQuickCustomerErrors({})
    setShowQuickAddCustomer(true)
  }

  function closeQuickAddCustomer() {
    setShowQuickAddCustomer(false)
    setQuickCustomerForm({ name: '', phone: '', address: '' })
    setQuickCustomerErrors({})
  }

  const quickCustomerInputClass = (field: keyof QuickCustomerValidationErrors) =>
    `input ${quickCustomerErrors[field] ? 'border-red-500 focus:ring-red-500' : ''}`

  const clearQuickCustomerError = (field: keyof QuickCustomerValidationErrors) => {
    if (!quickCustomerErrors[field]) return
    setQuickCustomerErrors(current => {
      const next = { ...current }
      delete next[field]
      return next
    })
  }

  async function handleAddCustomer(event?: React.FormEvent<HTMLFormElement>) {
    event?.preventDefault()

    const payload = {
      name: quickCustomerForm.name.trim(),
      phone: quickCustomerForm.phone.trim(),
      address: quickCustomerForm.address.trim(),
      opening_due: 0,
      is_active: true
    }
    const nextErrors: QuickCustomerValidationErrors = {}

    if (!payload.name) nextErrors.name = REQUIRED_FIELD_MESSAGE
    if (!payload.phone) nextErrors.phone = REQUIRED_FIELD_MESSAGE
    else if (!isValidBdPhone(payload.phone)) nextErrors.phone = INVALID_PHONE_MESSAGE

    if (!nextErrors.phone && await phoneBelongsToAnotherCustomer(payload.phone)) {
      nextErrors.phone = DUPLICATE_PHONE_MESSAGE
    }

    setQuickCustomerErrors(nextErrors)
    if (Object.keys(nextErrors).length > 0) return

    try {
      const { data, error } = await supabase
        .from('customers')
        .insert(payload)
        .select('id, name, phone, address, opening_due, created_at')
        .single()

      if (error) throw error
      toast.success('Customer added successfully')
      setCustomers(prev => [data, ...prev.filter(customer => customer.id !== data.id)])
      setForm(prev => ({
        ...prev,
        customer_id: data.id,
        customer_name: data.name,
        customer_phone: data.phone || '',
        customer_address: data.address || ''
      }))
      setCustomerSearch(`${data.name || ''}${data.phone ? ` (${data.phone})` : ''}`)
      setShowCustomerSuggestions(false)
      closeQuickAddCustomer()
    } catch (e: any) {
      toast.error(e.message || 'Failed to add customer')
    }
  }

  function removeMissingProductColumn(payload: any, error: any) {
    const message = String(error?.message || '')
    const match = message.match(/'([^']+)' column|column "([^"]+)"/i)
    const column = match?.[1] || match?.[2]
    if (!column || !(column in payload)) return payload
    const next = { ...payload }
    delete next[column]
    return next
  }

  async function createQuickProductInventory(_productId: string, _openingQty: number, _costPrice: number, _sellingPrice: number) {
    // The backend bootstraps inventory + opening stock batch when the
    // product is created (POST /products) - nothing to do client-side.
  }

  async function handleAddProduct() {
    const productCode = quickProductForm.product_code.trim()
    const productName = quickProductForm.name.trim()

    if (!productCode || !productName || !quickProductForm.supplier_id) {
      toast.error('Code, Product Name, and Supplier are required')
      return
    }

    try {
      const basePayload: any = {
        product_code: productCode,
        name: productName,
        image_url: quickProductForm.image_url || null,
        category: quickProductForm.category.trim() || null,
        supplier_id: quickProductForm.supplier_id || null,
        cost_price: Number(quickProductForm.cost_price || 0),
        selling_price: Number(quickProductForm.selling_price || 0),
        dp_discount: Number(quickProductForm.dp_discount || 0),
        mrp_discount: Number(quickProductForm.mrp_discount || 0),
        opening_qty: Number(quickProductForm.opening_qty || 0),
        size: quickProductForm.size || null,
        weight: quickProductForm.weight || null,
        is_active: true,
        owner_id: profile?.owner_id || user?.id,
      }

      let payload = basePayload
      let { data: product, error } = await supabase
        .from('products')
        .insert(payload)
        .select('id, product_code, name, selling_price, cost_price, image_url')
        .maybeSingle()

      for (let attempt = 0; error && attempt < 3; attempt += 1) {
        const retryPayload = removeMissingProductColumn(payload, error)
        if (retryPayload === payload) break
        payload = retryPayload
        const retry = await supabase
          .from('products')
          .insert(payload)
          .select('id, product_code, name, selling_price, cost_price, image_url')
          .maybeSingle()
        product = retry.data
        error = retry.error
      }

      if (error) {
        if (error.code === '23505' || String(error.message || '').toLowerCase().includes('duplicate')) {
          toast.error('Product code already exists')
          return
        }
        throw error
      }
      if (!product) throw new Error('Failed to create product')

      const openingQty = Number(quickProductForm.opening_qty || 0)
      await createQuickProductInventory(product.id, openingQty, quickProductForm.cost_price, quickProductForm.selling_price)

      setProducts(prev => [product, ...prev.filter(item => item.id !== product.id)])
      setInventoryMap(prev => ({ ...prev, [product.id]: openingQty }))
      setProductSearch(product.name)
      setShowQuickAddProduct(false)
      setQuickProductForm({ product_code: '', name: '', image_url: '', category: '', supplier_id: '', cost_price: 0, dp_discount: 0, selling_price: 0, mrp_discount: 0, opening_qty: 0, size: '', weight: '' })
      toast.success('Product added. You can sell it now.')
    } catch (error: any) {
      toast.error(error.message || 'Failed to add product')
    }
  }

  // Calculations
  const subtotal = items.reduce((s, i) => s + (i.selling_price * i.qty), 0)
  const totalDiscount = items.reduce((s, i) => s + (i.discount_amount * i.qty), 0)
  const discountedSubtotal = items.reduce((s, i) => s + i.total_amount, 0)
  // The customer's outstanding balance, read rather than typed.
  //
  // It used to be a box the operator filled in, which meant remembering to,
  // reading the figure off the card on the left, and typing it correctly - and
  // a blank box quietly billed only the goods. Derived here, it is right by
  // construction and cannot go stale when the customer changes.
  //
  // currentCustomerPreviousDue is a function declaration further down, so it is
  // hoisted and callable here.
  const customerPreviousDue = currentCustomerPreviousDue(form.customer_id)

  // Zero while editing: the original collection is already its own customer
  // payment, and re-opening it here would book the old due a second time.
  const previousDuePay = editingSale ? 0 : customerPreviousDue

  // What the customer hands over today: this invoice plus their old balance.
  const grandTotal = discountedSubtotal + previousDuePay
  const paymentRowsWithAmount = paymentRows.map(row => ({
    ...row,
    amount: Math.max(0, Number(row.amount || 0)),
  }))
  const totalPaid = paymentRowsWithAmount.reduce((sum, row) => sum + row.amount, 0)
  const due = Math.max(0, grandTotal - totalPaid)
  const validPaymentRows = paymentRowsWithAmount.filter(row => row.account_id && row.amount > 0)

  function updatePaymentRow(rowId: string, field: 'account_id' | 'amount', value: string | number) {
    setPaymentRows(current => current.map(row => {
      if (row.id !== rowId) return row
      if (field === 'account_id') {
        const account = accounts.find(item => item.id === value)
        return { ...row, account_id: String(value || ''), account_name: account?.name || '' }
      }
      return { ...row, amount: Math.max(0, Number(value || 0)) }
    }))
  }

  function removePaymentRow(rowId: string) {
    setPaymentRows(current => current.length > 1
      ? current.filter(row => row.id !== rowId)
      : [emptyPaymentRow()]
    )
  }

  function saleNotesForPaymentStatus(notes: string, paidAmount: number) {
    const trimmedNotes = String(notes || '').trim()
    if (paidAmount > 0 || trimmedNotes.toLowerCase().includes('due sell')) return trimmedNotes
    return [trimmedNotes, 'Due Sell'].filter(Boolean).join('\n')
  }

  function itemHasSaleValue(item: SaleItem) {
    return Boolean(
      String(item.product_name || item.product_code || '').trim() ||
      Number(item.selling_price || 0) > 0 ||
      Number(item.total_amount || 0) > 0
    )
  }

  function saleItemName(item: SaleItem) {
    return String(item.product_name || item.product_code || 'Manual Item').trim()
  }


  // The Customer Dashboard's rule, so a sale owes the same on every screen.
  const saleOutstandingAmount = (sale: any) => saleDue(sale)

  async function applyFifoCostToSaleItem(row: any, source: SaleItem, qty: number) {
    if (!row?.id || !source?.product_id || !isUuid(source.product_id) || qty <= 0) return Number(source.cost_price || 0)
    const manualCost = Number(source.cost_price || 0)
    const unitCost = await setManualCostForSaleItem({
      saleId: row.sale_id,
      saleItemId: row.id,
      productId: source.product_id,
      qty,
      unitCost: manualCost,
      userId: user?.id,
    })
    saveStorageValue(costFallbackKey, row.id, unitCost)
    row.cost_price = unitCost
    return unitCost
  }


  async function createInitialDeliveries(saleId: string, invoiceNo: string, insertedItems: any[], sourceItems: SaleItem[]) {
    const deliveryRows = insertedItems
      .map((row: any, idx: number) => ({ row, source: sourceItems[idx] }))
      .filter(({ source }) => source?.delivery_status === 'delivered' && Number(source.qty || 0) > 0)

    for (const { row, source } of deliveryRows) {
      const deliveryPayload = {
        sale_id: saleId,
        sale_item_id: row.id,
        delivery_date: form.date,
        delivered_qty: source.qty,
        delivered_by: profile?.full_name || '',
        notes: 'Delivered at order time',
        created_by: user?.id,
      }
      // One backend call does the lot, in a single transaction: writes the
      // delivery, raises the item's delivered_qty and recomputes the sale's
      // delivery status. The three separate table writes this replaces went
      // through an API layer that supports none of them - inserting into
      // sale_deliveries and inventory_history, and updating sale_items, each
      // failed, and the sale_items one threw hard enough to abandon the FIFO
      // costing below it. Stock movement is already handled inside the sale
      // transaction on the server.
      await addSaleDelivery(saleId, {
        sale_item_id: row.id,
        delivery_date: form.date,
        delivered_qty: source.qty,
        delivered_by: deliveryPayload.delivered_by,
        notes: `Delivered at order time - invoice ${invoiceNo}`,
      })

      saveDeliveryFallback(row.id, { ...deliveryPayload, id: `${row.id}-delivery` })

      await applyFifoCostToSaleItem(row, source, source.qty)
    }

    if (deliveryRows.length > 0) {
      await refreshDeliveryStatus(saleId)
    }
  }

  function salePaymentPayloads(saleId: string, invoiceNo: string, rows: PaymentRow[]) {
    return rows.map(row => ({
      sale_id: saleId,
      invoice_no: invoiceNo,
      date: form.date,
      customer_id: form.customer_id || null,
      customer_name: form.customer_name || '',
      account_id: row.account_id,
      account_name: '',
      amount: row.amount,
      created_by: user?.id,
    }))
  }

  function ledgerSaleFromSavedSale(sale: any, savedValues: any, insertedItems: any[], sourceItems: SaleItem[], salePayments: any[] = []) {
    const saleItems = insertedItems.map((item: any, idx: number) => {
      const source = sourceItems[idx]
      const deliveredQty = source?.delivery_status === 'delivered' ? Number(source.qty || 0) : 0

      return {
        ...item,
        delivered_qty: deliveredQty,
        sale_deliveries: deliveredQty > 0
          ? [{ id: `${item.id}-delivery`, delivery_date: savedValues.date, delivered_qty: deliveredQty, delivered_by: profile?.full_name || '' }]
          : []
      }
    })

    return { ...sale, ...savedValues, sale_items: saleItems, sale_payments: salePayments }
  }

  function rememberInsertedItemCosts(insertedItems: any[], sourceItems: SaleItem[]) {
    insertedItems.forEach((item: any, idx: number) => {
      if (!item?.id) return
      saveStorageValue(costFallbackKey, item.id, Number(sourceItems[idx]?.cost_price || 0))
    })
  }

  function toggleSmsInvoice() {
    setSmsInvoice(prev => {
      localStorage.setItem(smsInvoiceKey, prev ? '0' : '1')
      return !prev
    })
  }

  function invoiceSmsText(invoiceNo: string, finalPaid: number, finalDue: number) {
    return buildInvoiceSms({
      businessName: business?.name_en || business?.name_bn || 'Invoice',
      businessAddress: business?.address || '',
      businessPhone: business?.phone || '',
      invoiceNo,
      date: formatDate(form.date),
      customerName: form.customer_name || form.customer_phone || 'Customer',
      subtotal,
      discount: totalDiscount,
      grandTotal,
      paid: finalPaid,
      due: finalDue,
    })
  }

  // Fired after the sale is already saved. A failure here must never look like
  // the sale failed, so it only warns - the invoice is on the books either way.
  async function textInvoiceToCustomer(invoiceNo: string, finalPaid: number, finalDue: number) {
    if (!smsInvoice) return
    if (!isValidBdPhone(form.customer_phone)) {
      toast.error('Invoice SMS skipped - the customer has no valid phone number')
      return
    }
    try {
      await sendSms({ recipients: [form.customer_phone], message: invoiceSmsText(invoiceNo, finalPaid, finalDue) })
      toast.success('Invoice sent to the customer by SMS')
    } catch (error: any) {
      toast.error(smsFailureMessage(error, 'Sale saved'))
    }
  }

  async function save(isCashSale: boolean) {
    if ((!form.customer_name && !form.customer_phone) || items.every(i => !itemHasSaleValue(i))) {
      toast.error(t('sales_fillAllFields')); return
    }

    // A phone is optional (walk-in), but if one is typed it must be a valid
    // 11-digit BD number so we never save a broken contact.
    if (form.customer_phone && !isValidBdPhone(form.customer_phone)) {
      toast.error(INVALID_PHONE_MESSAGE); return
    }

    if (totalPaid > grandTotal) {
      toast.error('Total paid cannot be greater than total bill')
      return
    }

    const rowsWithPositiveAmount = paymentRowsWithAmount.filter(row => row.amount > 0)
    if (totalPaid > 0 && validPaymentRows.length !== rowsWithPositiveAmount.length) {
      toast.error('Please select an account for each payment amount')
      return
    }

    const validItems = items.filter(itemHasSaleValue)

    // A line with no purchase rate is saved with cost_price 0. Its profit is
    // simply not counted (reports treat an unknown cost as no profit rather
    // than as pure profit). Once the product's purchase rate is filled in
    // later, the backend backfills these lines and the profit shows up.
    const itemRows = validItems.map((item) => ({
      product_id: dbProductId(item.product_id),
      product_code: item.product_code || saleItemName(item),
      product_name: saleItemName(item),
      selling_price: item.selling_price,
      discount_pct: item.discount_pct,
      actual_price: item.actual_price,
      qty: item.qty,
      total_amount: item.total_amount,
      cost_price: item.cost_price,
    }))

    const finalPaid = validPaymentRows.length > 0
      ? validPaymentRows.reduce((sum, row) => sum + row.amount, 0)
      : 0

    // The invoice only ever bills the goods. Money is applied to this invoice
    // first; anything beyond it (up to what was entered in "Previous Due") is
    // booked separately as a payment against the customer's old balance, so the
    // old due actually clears instead of being billed a second time here.
    const invoiceTotal = discountedSubtotal
    const paidToInvoice = Math.min(finalPaid, invoiceTotal)
    const paidToPreviousDue = Math.max(0, Math.min(finalPaid - paidToInvoice, previousDuePay))
    const finalDue = Math.max(0, invoiceTotal - paidToInvoice)
    const primaryPayment = validPaymentRows[0]

    // Split the payment rows the same way, so each account is credited with
    // exactly what it received across the two records.
    let invoiceRemaining = paidToInvoice
    const invoicePaymentRows: { account_id: string; amount: number }[] = []
    const duePaymentRows: { account_id: string; amount: number }[] = []
    validPaymentRows.forEach(row => {
      const toInvoice = Math.min(row.amount, invoiceRemaining)
      invoiceRemaining -= toInvoice
      if (toInvoice > 0) invoicePaymentRows.push({ account_id: row.account_id, amount: toInvoice })
      const leftover = row.amount - toInvoice
      if (leftover > 0) duePaymentRows.push({ account_id: row.account_id, amount: leftover })
    })

    // The server resolves this: resolveInvoiceNo finds the next free number and
    // suffixes if the requested one is taken, inside the same transaction that
    // writes the sale. The old client-side pre-check was a query per attempt that
    // could not be authoritative anyway - between the check and the insert another
    // till could take the number - and the number it reported is not necessarily
    // the one that was saved. savedSale.invoice_no below is.
    const invoiceNo = form.invoice_no
    const saleValues = {
      ...form,
      invoice_no: invoiceNo,
      customer_id: form.customer_id || null,
      customer_name: form.customer_name || form.customer_phone || 'Walk-in Customer',
      customer_address: form.customer_address || '',
      account_id: primaryPayment?.account_id || null,
      account_name: '',
      subtotal: subtotal,
      discount_amount: totalDiscount,
      net_amount: invoiceTotal,
      paid_amount: paidToInvoice,
      due_amount: finalDue,
      notes: saleNotesForPaymentStatus(form.notes, paidToInvoice),
      status: 'completed'
    }
    const previewItems = validItems.map((item, idx) => ({
      ...itemRows[idx],
      id: `${invoiceNo}-${idx}`,
      delivered_qty: item.delivery_status === 'delivered' ? item.qty : 0,
      sale_deliveries: item.delivery_status === 'delivered'
        ? [{ id: `${invoiceNo}-${idx}-delivery`, delivery_date: form.date, delivered_qty: item.qty, delivered_by: profile?.full_name || '' }]
        : []
    }))

    try {
      // The backend saves the sale, items, payments, deliveries and runs the
      // FIFO costing in one transaction (POST /sales, PUT /sales/:id).
      const salePayload = {
        ...saleValues,
        items: validItems.map((item, idx) => ({
          ...itemRows[idx],
          delivered_qty: item.delivery_status === 'delivered' ? Number(item.qty || 0) : 0,
        })),
        payments: invoicePaymentRows.map(row => ({
          date: form.date,
          account_id: row.account_id,
          account_name: '',
          amount: row.amount,
        })),
      }

      const savedSale = editingSale
        ? await updateSaleRequest(editingSale.id, salePayload)
        : await createSaleRequest(salePayload)

      // Settle the old balance with a real customer payment, which is what the
      // previous-due figure is calculated from. Failing here must not lose the
      // sale that already saved, so it only warns.
      //
      // This runs on the edit path too. It used to sit below an early `return`
      // for editingSale, so collecting previous due while editing an invoice was
      // silently dropped - the cash was taken at the counter and no record of it
      // existed anywhere. editSale() deliberately resets previousDuePay to 0
      // (the original collection is already its own customer payment), so any
      // figure entered during an edit is a NEW collection and belongs here.
      // The number the server actually saved: resolveInvoiceNo may have suffixed
      // the requested one if another till had taken it, and the note and the SMS
      // have to name the invoice the customer is holding.
      const savedInvoiceNo = savedSale?.invoice_no || invoiceNo

      if (paidToPreviousDue > 0 && form.customer_id) {
        try {
          await Promise.all(duePaymentRows.map(row => createCustomerPayment({
            date: form.date,
            customer_id: form.customer_id,
            customer_name: form.customer_name || '',
            amount: row.amount,
            account_id: row.account_id,
            account_name: accounts.find(a => a.id === row.account_id)?.name || '',
            notes: `Previous due collected with invoice ${savedInvoiceNo}`,
            created_by: user?.id,
          })))
        } catch (error: any) {
          toast.error(`Sale saved, but the previous-due payment failed: ${error?.message || 'unknown error'}`)
        }
      }

      await clearPublishedDraft()

      if (editingSale) {
        await touchOwnerActivity(true)
        toast.success(t('common_updated'))
        setSales(prev => prev.map(s => s.id === editingSale.id ? savedSale : s))
        setSelectedSale(savedSale)
        setShowInvoice(true)
        navigate('/sales/ledger')
        await loadAll()
        resetForm()
        return
      }

      await touchOwnerActivity(true)
      toast.success(t('sales_saved'))
      // Before resetForm(), which clears the customer and totals the SMS needs.
      await textInvoiceToCustomer(savedInvoiceNo, finalPaid, finalDue)
      setSales(prev => [savedSale, ...prev.filter(s => s.id !== savedSale.id)])
      setSelectedSale(savedSale)
      setShowInvoice(true)
      navigate('/sales/ledger')
      await loadAll()
      resetForm()
    } catch (err: any) {
      toast.error(err.message || t('common_error'))
    }
  }

  /**
   * Write a sale's split payments to the server, and only to the server.
   *
   * There used to be a localStorage fallback here that fired when the error text
   * contained 'sale_payments' OR 'does not exist', then showed a green "Split
   * payment saved with local fallback." Both halves of that test were wrong:
   *
   *   - 'does not exist' matches real server rejections. "Account does not
   *     exist" and "Customer does not exist" both routed genuine money records
   *     into the browser while telling the operator they were saved.
   *   - Those stranded rows were then merged into the Balance sheet, so the same
   *     page showed different account balances on two computers, and a fallback
   *     row for a since-deleted sale kept adding to cash sales forever.
   *
   * The `sale_payments` endpoint exists and has for a long time. A failure here
   * has to surface: the sale itself is already saved by this point, so the caller
   * shows the error and the operator can re-enter the payment split rather than
   * discovering months later that the cash was never booked.
   *
   * The browser copy is still CLEARED on every successful write, so any rows left
   * over from when the fallback was live disappear as soon as that sale is saved
   * again - and readStorageRows is still read on load, so until then they are
   * visible rather than silently dropped.
   */
  async function saveSalePayments(saleId: string, invoiceNo: string, paymentRowsToSave: PaymentRow[]) {
    const { error: deleteError } = await supabase.from('sale_payments').delete().eq('sale_id', saleId)
    if (deleteError) throw deleteError

    if (paymentRowsToSave.length > 0) {
      const rows = salePaymentPayloads(saleId, invoiceNo, paymentRowsToSave)
      const { error } = await supabase.from('sale_payments').insert(rows)
      if (error) throw error
    }

    saveStorageRows(salePaymentsFallbackKey, saleId, [])
  }

  /**
   * Park the invoice as it stands.
   *
   * No validation, deliberately: an invoice with no customer yet and one blank
   * line is exactly what this button is for, and save() would refuse it.
   */
  async function saveAsDraft() {
    if (savingDraft) return

    const body = {
      kind: 'sale' as const,
      title: form.customer_name || form.customer_phone || 'No customer chosen',
      subtitle: form.invoice_no || '',
      amount: grandTotal,
      payload_version: SALE_DRAFT_VERSION,
      data: {
        v: SALE_DRAFT_VERSION, form, items, paymentRows,
      } as unknown as Record<string, unknown>,
    }

    try {
      setSavingDraft(true)
      if (draftId) {
        await updateDraft(draftId, body)
      } else {
        const created = await saveDraftRequest(body)
        setDraftId(created.id)
      }
      void touchOwnerActivity(true)
      toast.success('Saved to Draft Sales')
    } catch (error: any) {
      toast.error(error?.message || 'Could not save this draft')
    } finally {
      setSavingDraft(false)
    }
  }

  async function openDraft(id: string) {
    try {
      const draft = await getDraft(id)
      const payload = draft.data
      if (!isSaleDraftPayload(payload)) {
        toast.error(STALE_DRAFT_MESSAGE)
        return
      }

      const savedForm = payload.form
      setForm({ ...savedForm })
      setCustomerSearch(`${savedForm.customer_name || ''}${savedForm.customer_phone ? ` (${savedForm.customer_phone})` : ''}`)
      setShowCustomerSuggestions(false)
      setItems(payload.items as unknown as SaleItem[])
      setPaymentRows((payload.paymentRows as unknown as PaymentRow[]).length > 0
        ? (payload.paymentRows as unknown as PaymentRow[])
        : [emptyPaymentRow()])

      // Previous due needs no restoring and no clamping any more. It used to be
      // saved into the draft and carefully trimmed back on open, because a
      // draft written on Monday could claim 5,000 the customer settled on
      // Tuesday - publishing it unclamped booked a payment against a due that
      // no longer existed and pushed their ledger negative. Now it is read from
      // the customer's live balance every render, so the stale figure it was
      // guarding against cannot exist.
      setDraftId(draft.id)
      toast.success('Draft loaded')
    } catch (error: any) {
      toast.error(error?.message || 'Could not open that draft')
    }
  }

  /**
   * The invoice is saved; the draft that became it is no longer wanted.
   *
   * Never rolls the sale back and never reports the save as failed. A 404 means
   * somebody else already cleared it, which is the outcome anyway. Anything
   * else leaves a draft that outlived its invoice - untidy, and the draft page
   * has a Delete button - whereas calling the save a failure would have the
   * operator write the same invoice twice.
   */
  async function clearPublishedDraft() {
    if (!draftId) return
    try {
      await deleteDraft(draftId)
    } catch (error: any) {
      if (!(error instanceof ApiError && error.status === 404)) {
        toast('Invoice saved. The draft could not be removed - delete it from Draft Sales.')
      }
    }
    setDraftId(null)
  }

  function resetForm() {
    setEditingSale(null)
    setDraftId(null)
    setForm({
      invoice_no: generateInvoiceNo(),
      date: todayISO(),
      customer_id: '',
      customer_name: '',
      customer_phone: '',
      customer_address: '',
      account_id: '',
      account_name: '',
      notes: ''
    })
    setCustomerSearch('')
    setShowCustomerSuggestions(false)
    // The product search was left behind, so the next invoice opened with the
    // last one's search still filtering the picker.
    setProductSearch('')
    setItems([emptyItem()])
    setPaymentRows([emptyPaymentRow()])
  }

  function editSale(sale: any) {
    setEditingSale(sale)
    setForm({
      invoice_no: sale.invoice_no,
      date: sale.date,
      customer_id: sale.customer_id || '',
      customer_name: sale.customer_name || '',
      customer_phone: sale.customer_phone || '',
      customer_address: sale.customer_address || '',
      account_id: sale.account_id || '',
      account_name: sale.account_name || '',
      notes: sale.notes || '',
    })
    setCustomerSearch(`${sale.customer_name || ''}${sale.customer_phone ? ` (${sale.customer_phone})` : ''}`)
    setShowCustomerSuggestions(false)
    
    setItems((sale.sale_items || []).map((item: any) => {
      // Find matching product image from memory
      const matchingProduct = products.find(p => p.id === item.product_id)
      return {
        product_id: item.product_id,
        product_code: item.product_code,
        product_name: item.product_name,
        selling_price: Number(item.selling_price || 0),
        discount_amount: Math.max(0, Number(item.selling_price || 0) - Number(item.actual_price || 0)),
        discount_pct: Number(item.discount_pct || 0),
        actual_price: Number(item.actual_price || 0),
        qty: Number(item.qty || 0),
        total_amount: Number(item.total_amount || 0),
        cost_price: Number(item.cost_price || 0),
        delivery_status: pendingQty(item) > 0 ? 'undelivered' : 'delivered',
        image_url: matchingProduct?.image_url
      }
    }))
    
    const existingPayments = salePaymentRowsForInvoice(sale)
    setPaymentRows(existingPayments.length > 0
      ? existingPayments.map((payment, index) => ({
          id: payment.id || `${sale.id || Date.now()}-payment-${index}`,
          account_id: payment.account_id || '',
          account_name: payment.account_name || '',
          amount: Number(payment.amount || 0),
        }))
      : [emptyPaymentRow()]
    )
    
    // Previous-due collection is booked as a separate customer payment, never
    // as part of this invoice, so editing a sale never re-opens it - which
    // previousDuePay now expresses directly by reading 0 while editingSale is
    // set, rather than by being reset here and hoping nothing sets it back.

    navigate('/sales')
  }

  async function deleteSale(sale: any) {
    if (!(await confirmAction({ message: `${t('common_delete')} ${sale.invoice_no}?` }))) return
    try {
      // The backend releases FIFO layers, restores inventory and snapshots
      // the sale into the recycle bin in one transaction.
      await deleteSaleRequest(sale.id, {
        type: 'sales',
        title: sale.customer_name || '-',
        subtitle: sale.invoice_no || '-',
        amount: Number(sale.net_amount || 0),
      })
      await touchOwnerActivity(true)
      toast.success(t('common_deleted'))
      loadAll()
    } catch (err: any) {
      toast.error(err.message || t('common_error'))
    }
  }

  function saleDiscount(sale: any) {
    const stored = Number(sale.discount_amount || 0)
    return stored || (sale.sale_items || []).reduce((sum: number, item: any) =>
      sum + (Number(item.selling_price || 0) - Number(item.actual_price || 0)) * Number(item.qty || 0), 0)
  }

  function saleGrossTotal(sale: any) {
    const itemTotal = (sale.sale_items || []).reduce((sum: number, item: any) =>
      sum + Number(item.selling_price || 0) * Number(item.qty || 0), 0)
    return itemTotal || Number(sale.subtotal || 0) || Number(sale.net_amount || 0) + saleDiscount(sale)
  }

  function saleSubtotalAfterDiscount(sale: any) {
    return Math.max(0, saleGrossTotal(sale) - saleDiscount(sale))
  }

  function salePurchaseAmount(sale: any) {
    return (sale.sale_items || []).reduce((sum: number, item: any) =>
      sum + Number(item.cost_price || 0) * Number(item.qty || 0), 0)
  }

  function saleProfit(sale: any) {
    const saleItems = sale.sale_items || []
    if (saleItems.length === 0) return 0
    return saleItems.reduce((sum: number, item: any) => sum + itemProfit(item), 0)
  }

  function saleHasMissingPurchaseAmount(sale: any) {
    const saleItems = sale.sale_items || []
    return saleItems.some((item: any) => Number(item.cost_price || 0) <= 0)
  }

  function formatInvoiceDateTime(value?: string) {
    const date = value ? new Date(value) : new Date()
    if (Number.isNaN(date.getTime())) return '-'
    const timePart = date.toLocaleTimeString('en-US', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    })
    // Non-breaking spaces (written as \u00A0 so they stay visible in
    // the source) keep "at 12:44 PM" from wrapping the AM/PM onto its
    // own line on the printed invoice.
    return `${formatDate(date)}\u00A0at\u00A0${timePart.replace(' ', '\u00A0')}`
  }

  const handlePrint = useReactToPrint({ content: () => invoiceRef.current })
  const safeText = (value: unknown) => String(value ?? '')
  const safeLower = (value: unknown) => safeText(value).toLowerCase()
  const isSaleDeliveriesMissing = (error: any) =>
    String(error?.message || '').includes('sale_deliveries') ||
    String(error?.message || '').includes('public.sale_deliveries')

  function deliveredQty(item: any) {
    const fromHistory = (item.sale_deliveries || []).reduce((sum: number, delivery: any) => sum + Number(delivery.delivered_qty || 0), 0)
    return fromHistory || Number(item.delivered_qty || 0)
  }

  function pendingQty(item: any) {
    return Math.max(0, Number(item.qty || 0) - deliveredQty(item))
  }

  function saleDeliveredQty(sale: any) {
    return (sale.sale_items || []).reduce((sum: number, item: any) => sum + deliveredQty(item), 0)
  }

  function salePendingQty(sale: any) {
    return (sale.sale_items || []).reduce((sum: number, item: any) => sum + pendingQty(item), 0)
  }

  function deliveryStatus(sale: any) {
    const pending = salePendingQty(sale)
    const delivered = saleDeliveredQty(sale)
    if (pending <= 0) return 'delivered'
    if (delivered > 0) return 'partial'
    return 'pending'
  }

  async function refreshDeliveryStatus(saleId: string) {
    const { data: allItems, error } = await supabase
      .from('sale_items')
      .select('id, qty, delivered_qty')
      .eq('sale_id', saleId)

    if (error) {
      if (String(error.message || '').includes('delivered_qty')) return
      throw error
    }

    const { data: deliveries, error: deliveriesError } = await supabase
      .from('sale_deliveries')
      .select('sale_item_id, delivered_qty')
      .eq('sale_id', saleId)

    let deliveryRows = deliveries || []
    if (deliveriesError) {
      if (!isSaleDeliveriesMissing(deliveriesError)) throw deliveriesError
      deliveryRows = []
    }

    const deliveriesByItem = deliveryRows.reduce((map: Record<string, number>, delivery: any) => {
      if (!delivery.sale_item_id) return map
      map[delivery.sale_item_id] = (map[delivery.sale_item_id] || 0) + Number(delivery.delivered_qty || 0)
      return map
    }, {})

    const delivered = (allItems || []).reduce((sum: number, item: any) => {
      const historyQty = deliveriesByItem[item.id] || 0
      return sum + (historyQty || Number(item.delivered_qty || 0))
    }, 0)
    const total = (allItems || []).reduce((sum: number, item: any) => sum + Number(item.qty || 0), 0)
    const status = total > 0 && delivered >= total ? 'delivered' : delivered > 0 ? 'partial' : 'pending'
    const { error: statusError } = await supabase
      .from('sales')
      .update({ delivery_status: status, updated_at: new Date().toISOString() })
      .eq('id', saleId)

    if (statusError && !String(statusError.message || '').includes('delivery_status')) {
      throw statusError
    }
  }

  /**
   * Remove one delivery record.
   *
   * DELETE /sales/deliveries/:id has existed all along with nothing calling it,
   * so a delivery entered with the wrong quantity could never be corrected and
   * the sale's delivery status stayed wrong permanently. The server reverses the
   * item's delivered_qty and recomputes the status.
   */
  async function removeDelivery(delivery: any) {
    if (!delivery?.id) return
    if (!(await confirmAction({
      message: `Delete this delivery of ${delivery.delivered_qty} ${delivery.product_name || 'item'}?`,
    }))) return

    try {
      await deleteSaleDelivery(delivery.id)
      await touchOwnerActivity(true)
      toast.success(t('common_deleted'))
      await loadAll()
    } catch (error: any) {
      toast.error(error?.message || 'Could not delete this delivery')
    }
  }

  async function saveDelivery() {
    if (!deliveryItem) return
    const maxQty = pendingQty(deliveryItem)
    if (deliveryForm.delivered_qty <= 0 || deliveryForm.delivered_qty > maxQty) {
      toast.error(`Delivery quantity must be between 1 and ${maxQty}`)
      return
    }

    try {
      // POST /sales/:id/deliveries records the delivery, bumps the item's
      // delivered_qty and refreshes the sale delivery status atomically.
      await addSaleDelivery(deliveryItem.sale_id, {
        sale_item_id: deliveryItem.id,
        delivery_date: deliveryForm.delivery_date,
        delivered_qty: deliveryForm.delivered_qty,
        delivered_by: deliveryForm.delivered_by,
        notes: deliveryForm.notes,
      })

      await touchOwnerActivity(true)
      toast.success('Product delivered successfully')
      setShowDeliveryModal(false)
      setDeliveryItem(null)
      setDeliveryForm({
        delivery_date: todayISO(),
        delivered_by: '',
        delivered_qty: 1,
        notes: ''
      })
      await loadAll()
    } catch (err: any) {
      toast.error(err.message || t('common_error'))
    }
  }

  async function updateSaleItemCost(itemId: string, costPrice: number) {
    saveStorageValue(costFallbackKey, itemId, costPrice)

    try {
      // Server releases the old cost layers and re-applies the manual rate.
      await setManualSaleItemCost(itemId, costPrice)
    } catch (err: any) {
      toast.error(err.message || 'Failed to update purchase rate')
      return
    }

    setSales(prev => prev.map(sale => ({
      ...sale,
      sale_items: (sale.sale_items || []).map((item: any) =>
        item.id === itemId ? { ...item, cost_price: costPrice } : item
      )
    })))
    toast.success('Purchase rate updated')
  }
  
  function dateInputValue(date: Date) {
    const year = date.getFullYear()
    const month = String(date.getMonth() + 1).padStart(2, '0')
    const day = String(date.getDate()).padStart(2, '0')
    return `${year}-${month}-${day}`
  }

  function ledgerDateRange() {
    const now = new Date()
    const today = dateInputValue(now)

    if (ledgerDateFilter === 'all') return { from: '', to: '' }
    if (ledgerDateFilter === 'today') return { from: today, to: today }
    if (ledgerDateFilter === 'yesterday') {
      const yesterday = new Date(now)
      yesterday.setDate(now.getDate() - 1)
      const value = dateInputValue(yesterday)
      return { from: value, to: value }
    }
    if (ledgerDateFilter === 'month') {
      const firstDay = new Date(now.getFullYear(), now.getMonth(), 1)
      const lastDay = new Date(now.getFullYear(), now.getMonth() + 1, 0)
      return { from: dateInputValue(firstDay), to: dateInputValue(lastDay) }
    }
    if (ledgerDateFilter === 'year') {
      return { from: `${now.getFullYear()}-01-01`, to: `${now.getFullYear()}-12-31` }
    }

    return { from: customDateFrom, to: customDateTo }
  }

  function saleDateValue(sale: any) {
    return safeText(sale?.date || sale?.created_at).slice(0, 10)
  }

  function isSaleInLedgerDateRange(sale: any) {
    const { from, to } = ledgerDateRange()
    const saleDate = saleDateValue(sale)
    if (!saleDate) return false
    if (from && saleDate < from) return false
    if (to && saleDate > to) return false
    return true
  }

  // History table search filter
  const normalizedSearch = search.toLowerCase()
  // Memoised because it is not cheap: the date test builds Date objects per
  // sale, and without this the whole ledger was re-filtered on every render -
  // including every keystroke in the sale form, which touches none of it.
  const filteredSales = useMemo(() => sales.filter(s =>
    (
      !search ||
      safeLower(s.customer_name).includes(normalizedSearch) ||
      safeLower(s.invoice_no).includes(normalizedSearch) ||
      safeLower(saleAccountDisplay(s)).includes(normalizedSearch) ||
      safeText(s.customer_phone).includes(search)
    ) &&
    (deliveryFilter === 'all' || deliveryStatus(s) === deliveryFilter) &&
    isSaleInLedgerDateRange(s)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  ), [sales, search, normalizedSearch, deliveryFilter, ledgerDateFilter, customDateFrom, customDateTo, accounts])
  // Computed over EVERY filtered sale, not the rendered slice - the ledger
  // total has to cover the whole filter or it is simply wrong.
  const filteredSalesTotal = filteredSales.reduce((sum, sale) => sum + saleSubtotalAfterDiscount(sale), 0)
  // Draws a slice at a time and grows as the reader scrolls. Every sale stays
  // in memory, so the total above and the filters below are unchanged.
  const ledgerRows = useProgressiveRows(filteredSales, { initial: 40, step: 40 })

  /**
   * The same sales read line by line - what the Sales History page used to be,
   * now a tab here, because it answers a question about the ledger rather than
   * a separate one: which PRODUCTS went out, and which are still waiting.
   *
   * Built from the date-and-search filter, then filtered again per line, so a
   * half-delivered invoice shows its delivered bed under Delivered and its
   * waiting wardrobe under Pending.
   */
  const ledgerProductRows = useMemo(
    () => saleProductRows(
      sales.filter(sale => isSaleInLedgerDateRange(sale)),
      { query: search, delivery: deliveryFilter },
    ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [sales, search, deliveryFilter, ledgerDateFilter, customDateFrom, customDateTo],
  )
  const ledgerProductTotals = saleProductTotals(ledgerProductRows)
  const productRowsShown = useProgressiveRows(ledgerProductRows, { initial: 40, step: 40 })
  const deliveryFilterOptions = [
    { key: 'all', label: 'All' },
    { key: 'pending', label: 'Pending' },
    { key: 'partial', label: 'Partial' },
    { key: 'delivered', label: 'Delivered' },
  ] as const
  const ledgerDateFilterOptions: { key: LedgerDateFilter; label: string }[] = [
    { key: 'all', label: 'All' },
    { key: 'today', label: 'Today' },
    { key: 'yesterday', label: 'Yesterday' },
    { key: 'month', label: 'This Month' },
    { key: 'year', label: 'This Year' },
    { key: 'custom', label: 'Custom Range' },
  ]

  function selectLedgerDateFilter(nextFilter: LedgerDateFilter) {
    setLedgerDateFilter(nextFilter)
    if (nextFilter === 'all') {
      setCustomDateFrom('')
      setCustomDateTo('')
    }
  }

  // Products left panel search filter
  const normalizedProductSearch = productSearch.toLowerCase()
  const productMatches = products.filter(p =>
    !productSearch ||
    safeLower(p.name).includes(normalizedProductSearch) ||
    safeLower(p.product_code).includes(normalizedProductSearch)
  )
  const productCategories = Array.from(
    new Set(products.map(p => String(p.category || '').trim()).filter(Boolean))
  ).sort()
  const filteredProducts = productMatches.filter(p => !categoryFilter || String(p.category || '') === categoryFilter)

  const invoiceLabels = lang === 'bn' ? {
    invoice: 'ইনভয়েস',
    originalCopy: 'মূল কপি (Original Copy)',
    invoiceNo: 'ইনভয়েস নম্বর',
    date: 'তারিখ',
    printTime: 'প্রিন্ট করার সময়',
    customerName: 'ক্রেতার নাম',
    mobile: 'মোবাইল',
    address: 'ঠিকানা',
    sellerName: 'বিক্রেতার নাম',
    sellerPhone: 'বিক্রেতার মোবাইল',
    sellerType: 'বিক্রেতার ধরন',
    productName: 'পণ্যের নাম',
    productCode: 'প্রোডাক্ট কোড',
    qty: 'পরিমাণ',
    unit: 'ইউনিট',
    unitPrice: 'ইউনিট মূল্য',
    total: 'মোট',
    pcs: 'পিস',
    previousDue: 'পূর্বের বাকি',
    currentDue: 'বর্তমান বাকি',
    totalDue: 'মোট বাকি',
    subtotal: 'সাব টোটাল',
    discount: '(-) ছাড়',
    deliveryCharge: 'ডেলিভারি চার্জ',
    otherCharge: 'অন্যান্য চার্জ',
    grandTotal: 'মোট',
    paid: 'পরিশোধিত',
    due: 'বাকি রয়েছে',
    amountWords: 'এমাউন্ট (কথায়)',
    amountWordsValue: 'হিসাব অনুযায়ী মোট টাকা মাত্র।',
    customerSignature: 'ক্রেতার স্বাক্ষর',
    sellerSignature: 'বিক্রেতার স্বাক্ষর',
    thankYou: 'ধন্যবাদ, আবার আসবেন।',
    noAddress: '[ক্রেতার ঠিকানা]',
  } : {
    invoice: 'Invoice',
    originalCopy: 'Original Copy',
    invoiceNo: 'Invoice No',
    date: 'Date',
    printTime: 'Print Time',
    customerName: 'Customer Name',
    mobile: 'Mobile',
    address: 'Address',
    sellerName: 'Seller Name',
    sellerPhone: 'Seller Phone',
    sellerType: 'Seller Type',
    productName: 'Product Name',
    productCode: 'Product Code',
    qty: 'Qty',
    unit: 'Unit',
    unitPrice: 'Unit Price',
    total: 'Total',
    pcs: 'Pcs',
    previousDue: 'Previous Due',
    currentDue: 'Current Due',
    totalDue: 'Total Due',
    subtotal: 'Subtotal',
    discount: '(-) Discount',
    deliveryCharge: 'Delivery Charge',
    otherCharge: 'Other Charge',
    grandTotal: 'Total',
    paid: 'Paid',
    due: 'Due',
    amountWords: 'Amount In Words',
    amountWordsValue: 'Only the total amount shown above.',
    customerSignature: 'Customer Signature',
    sellerSignature: 'Seller Signature',
    thankYou: 'Thank you, please visit again.',
    noAddress: '[Customer address]',
  }

  function invoiceItemSubtotal(sale: any) {
    return (sale.sale_items || []).reduce((sum: number, item: any) =>
      sum + Number(item.selling_price || 0) * Number(item.qty || 0), 0)
  }

  function invoiceTotalQty(sale: any) {
    return (sale.sale_items || []).reduce((sum: number, item: any) => sum + Number(item.qty || 0), 0)
  }

  function itemImageUrl(item: any) {
    return item.image_url || products.find(p => p.id === item.product_id)?.image_url || ''
  }

  function itemDiscountTotal(item: any) {
    return Math.max(0, Number(item.selling_price || 0) - Number(item.actual_price || 0)) * Number(item.qty || 0)
  }

  function itemProfit(item: any) {
    const costPrice = Number(item.cost_price || 0)
    if (costPrice <= 0) return 0
    return (Number(item.actual_price || 0) - costPrice) * Number(item.qty || 0)
  }

  function itemLatestDeliveryDate(item: any) {
    const deliveries = item.sale_deliveries || []
    if (deliveries.length === 0) return ''

    return deliveries
      .map((delivery: any) => delivery.delivery_date)
      .filter(Boolean)
      .sort((a: string, b: string) => new Date(b).getTime() - new Date(a).getTime())[0] || ''
  }

  function saleDeliveryRows(sale: any) {
    return (sale.sale_items || []).flatMap((item: any) =>
      (item.sale_deliveries || []).map((delivery: any) => ({ ...delivery, product_name: item.product_name }))
    )
  }

  function invoiceDeliveryCharge(sale: any) {
    const beforeCharge = invoiceItemSubtotal(sale) - saleDiscount(sale)
    return Math.max(0, Number(sale.net_amount || 0) - beforeCharge)
  }

  function roleLabel(role?: string) {
    const labels: Record<string, { en: string; bn: string }> = {
      owner: { en: 'Owner', bn: 'মালিক' },
      manager: { en: 'Manager', bn: 'ম্যানেজার' },
      sales_staff: { en: 'Sales Staff', bn: 'বিক্রয়কর্মী' },
      accountant: { en: 'Accountant', bn: 'হিসাবরক্ষক' },
    }
    return labels[role || '']?.[lang] || safeText(role).replace('_', ' ') || '-'
  }

  function saleSeller(sale: any) {
    return profilesMap[sale.created_by] || (sale.created_by === user?.id ? profile : null) || profile
  }

  function entryTime(entry: any) {
    const raw = entry.created_at || entry.date
    const time = raw ? new Date(raw).getTime() : 0
    return Number.isNaN(time) ? 0 : time
  }

  function previousDueForSale(sale: any) {
    if (!sale.customer_id) return 0
    const customer = customers.find(c => c.id === sale.customer_id)
    const saleTime = entryTime(sale)
    const openingDue = Number(customer?.opening_due || 0)
    const previousSalesDue = sales
      .filter(s => s.customer_id === sale.customer_id)
      .filter(s => s.id !== sale.id && s.invoice_no !== sale.invoice_no)
      .filter(s => !saleTime || entryTime(s) < saleTime)
      .reduce((sum, s) => sum + saleOutstandingAmount(s), 0)
    const paymentsBeforeSale = customerPayments
      .filter(payment => payment.customer_id === sale.customer_id)
      .filter(payment => !saleTime || entryTime(payment) < saleTime)
      .reduce((sum, payment) => sum + Number(payment.amount || 0), 0)

    return Math.max(0, openingDue + previousSalesDue - paymentsBeforeSale)
  }

  function calculateCustomerPreviousDue(
    customerId: string,
    customerOverride?: any,
    customerSales: any[] = sales,
    paymentsList: any[] = customerPayments
  ) {
    if (!customerId) return 0
    const customer = customerOverride || customers.find(c => c.id === customerId)
    // The shared rule, so the figure printed on an invoice is the one the
    // Customer Dashboard and the Due Received modal show. It also takes off a
    // discount written off on a collection, which this sum never did, and
    // leaves out a payment already settled against its own sale, which this sum
    // counted twice.
    //
    // Still clamped at zero: a printed invoice has no line for the business
    // owing the customer, so a credit reads as nothing owed rather than as a
    // negative previous balance.
    return Math.max(0, customerCurrentDue(
      customer?.opening_due,
      customerSales.filter(s => s.customer_id === customerId && (!editingSale || s.id !== editingSale.id)),
      paymentsList.filter(payment => payment.customer_id === customerId),
    ))
  }

  function currentCustomerPreviousDue(customerId: string) {
    if (!customerId) return 0
    return customerDueById[customerId] ?? calculateCustomerPreviousDue(customerId)
  }

  function saleCustomerAddress(sale: any) {
    const storedAddress = safeText(sale?.customer_address)
    if (storedAddress) return storedAddress

    const salePhone = safeText(sale?.customer_phone).replace(/\D/g, '')
    const saleName = safeText(sale?.customer_name).trim().toLowerCase()
    const customer = sale?.customer_id
      ? customers.find(c => c.id === sale.customer_id)
      : customers.find(c => {
          const customerPhone = safeText(c.phone).replace(/\D/g, '')
          const customerName = safeText(c.name).trim().toLowerCase()
          return (salePhone && customerPhone === salePhone) || (saleName && customerName === saleName)
        })

    return safeText(customer?.address)
  }

  function salePaymentRowsForInvoice(sale: any): PaymentRow[] {
    const splitPayments = Array.isArray(sale?.sale_payments)
      ? sale.sale_payments
          .map((payment: any, index: number) => ({
            id: payment.id || `${sale.id || 'sale'}-payment-${index}`,
            account_id: payment.account_id || '',
            account_name: accountNameById(payment.account_id) || safeText(payment.account_name),
            amount: Math.max(0, Number(payment.amount || 0)),
          }))
          .filter((payment: PaymentRow) => payment.amount > 0)
      : []

    if (splitPayments.length > 0) return splitPayments

    const paidAmount = Math.max(0, Number(sale?.paid_amount || 0))
    if (paidAmount <= 0) return []

    return [{
      id: `${sale?.id || 'sale'}-payment`,
      account_id: sale?.account_id || '',
      account_name: accountNameById(sale?.account_id) || safeText(sale?.account_name),
      amount: paidAmount,
    }]
  }

  function saleAccountDisplay(sale: any) {
    const accountNames = salePaymentRowsForInvoice(sale)
      .map(payment => safeText(payment.account_name))
      .filter(Boolean)

    const uniqueNames = accountNames.filter((name, index) => accountNames.indexOf(name) === index)
    if (uniqueNames.length > 0) return uniqueNames.join(' & ')

    return safeText(sale?.account_name) || '-'
  }

  const selectedSalePreviousDue = selectedSale ? previousDueForSale(selectedSale) : 0
  const selectedSaleInvoiceAmount = Number(selectedSale?.net_amount || 0)
  const selectedSalePaidAmount = Number(selectedSale?.paid_amount || 0)
  const selectedSaleTotalDue = selectedSalePreviousDue + selectedSaleInvoiceAmount
  const selectedSaleCurrentDue = Math.max(0, selectedSaleTotalDue - selectedSalePaidAmount)
  const selectedSaleCustomerAddress = selectedSale ? saleCustomerAddress(selectedSale) : ''
  const selectedSalePaymentRows = selectedSale ? salePaymentRowsForInvoice(selectedSale) : []
  const totalCustomerDue = Math.max(0, customerPreviousDue + due)
  const normalizedCustomerSearch = customerSearch.trim().toLowerCase()
  const customerSuggestions = normalizedCustomerSearch
    ? customers
        .filter(customer =>
          safeLower(customer.name).includes(normalizedCustomerSearch) ||
          safeText(customer.phone).toLowerCase().includes(normalizedCustomerSearch)
        )
        .slice(0, 8)
    : []

  function selectCustomer(customer: any) {
    setForm(current => ({
      ...current,
      customer_id: customer.id,
      customer_name: customer.name || '',
      customer_phone: customer.phone || '',
      customer_address: customer.address || '',
    }))
    setCustomerSearch(`${customer.name || ''}${customer.phone ? ` (${customer.phone})` : ''}`)
    setShowCustomerSuggestions(false)
  }

  useEffect(() => {
    const value = customerSearch.trim()
    if (!value || form.customer_id) return

    const valueDigits = value.replace(/\D/g, '')
    const exactCustomer = customers.find(customer => {
      const nameMatches = safeLower(customer.name) === value.toLowerCase()
      const phoneDigits = safeText(customer.phone).replace(/\D/g, '')
      const phoneMatches = valueDigits.length >= 6 && phoneDigits === valueDigits
      return nameMatches || phoneMatches
    })

    if (exactCustomer) selectCustomer(exactCustomer)
  }, [customerSearch, customers, form.customer_id])

  return (
    <div className={viewMode === 'create' ? 'p-6 space-y-6 bg-white min-h-screen' : 'flex h-full min-h-0 flex-col overflow-hidden bg-white p-6'}>
      <PageHeader
        title={viewMode === 'create' ? (editingSale ? t('sales_editInvoice') : 'New Sale / Create Invoice') : t('sales_ledger', 'Sales Ledger')}
        subtitle={viewMode === 'create' ? (editingSale ? t('sales_editInvoiceSub') : 'Manage and generate retail invoices') : 'Invoice ledger and profit management'}
        actions={
          viewMode === 'create' ? (
            <button
              onClick={() => {
                navigate('/sales/ledger')
                resetForm()
              }}
              className="btn-secondary flex items-center gap-2 border border-slate-200"
            >
              <Printer size={16} /> Sales Ledger
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setShowLedgerFinancials(value => !value)}
              className="btn-secondary flex items-center gap-2 border border-slate-200"
              title={showLedgerFinancials ? 'Hide purchase and profit' : 'Show purchase and profit'}
              aria-label={showLedgerFinancials ? 'Hide purchase and profit' : 'Show purchase and profit'}
            >
              {showLedgerFinancials ? <EyeOff size={16} /> : <Eye size={16} />}
            </button>
          )
        }
      />

      {viewMode === 'create' ? (
        <div className="grid grid-cols-12 gap-6 items-start">
          {/* LEFT COLUMN: Product Selector (3 cols) */}
          <div className="col-span-12 lg:col-span-4 xl:col-span-3 card h-[calc(100vh-170px)] flex flex-col p-4 bg-white">
            <h3 className="text-sm font-semibold text-slate-800 mb-3">Select Products</h3>
            
            <div className="flex gap-2 mb-4 flex-shrink-0">
              <div className="relative flex-1">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={16} />
                <input
                  value={productSearch}
                  onChange={e => setProductSearch(e.target.value)}
                  placeholder="Search by product name or code..."
                  className="input pl-9 text-xs"
                />
              </div>
              <button 
                onClick={() => setShowQuickAddProduct(true)}
                className="btn-secondary rounded-full p-2"
                title="Add New Product"
                aria-label="Add New Product"
              >
                <Plus size={16} />
              </button>
              <div className="relative">
                <button
                  onClick={() => setShowProductSort(current => !current)}
                  className={`p-2 border rounded-lg transition ${
                    categoryFilter === ''
                      ? 'border-slate-200 text-slate-500 hover:bg-neutral-100'
                      : 'border-brand-green bg-green-50 text-brand-green'
                  }`}
                  title="Filter by category"
                >
                  <Tag size={16} />
                </button>
                {showProductSort && (
                  <>
                    <div className="fixed inset-0 z-10" onClick={() => setShowProductSort(false)} />
                    <div className="absolute right-0 top-11 z-20 max-h-72 w-48 overflow-y-auto rounded-lg border border-slate-200 bg-white py-1 text-xs font-semibold shadow-lg">
                      <button
                        onClick={() => { setCategoryFilter(''); setShowProductSort(false) }}
                        className={`block w-full px-3 py-2 text-left hover:bg-neutral-100 ${categoryFilter === '' ? 'text-brand-green' : 'text-slate-700'}`}
                      >
                        All categories
                      </button>
                      {productCategories.map(category => (
                        <button
                          key={category}
                          onClick={() => { setCategoryFilter(category); setShowProductSort(false) }}
                          className={`block w-full px-3 py-2 text-left hover:bg-neutral-100 ${categoryFilter === category ? 'text-brand-green' : 'text-slate-700'}`}
                        >
                          {category}
                        </button>
                      ))}
                      {productCategories.length === 0 && <p className="px-3 py-2 text-slate-400">No categories</p>}
                    </div>
                  </>
                )}
              </div>
            </div>

            <div className="flex-1 overflow-y-auto space-y-3 pr-1">
              {filteredProducts.map(p => {
                const stock = inventoryMap[p.id] || 0
                return (
                  <div 
                    key={p.id} 
                    className="flex items-center gap-3 p-3 border border-slate-100 rounded-xl hover:border-slate-200 hover:shadow-sm transition bg-white"
                  >
                    {p.image_url ? (
                      <img 
                        src={p.image_url} loading="lazy" decoding="async" 
                        alt={safeText(p.name)} 
                        className="w-12 h-12 object-cover rounded-lg border border-slate-100 flex-shrink-0" 
                        onError={e => ((e.target as HTMLImageElement).style.display = 'none')} 
                      />
                    ) : (
                      <div className="w-12 h-12 bg-white rounded-lg flex items-center justify-center border border-slate-100 text-slate-300 flex-shrink-0">
                        <Image size={16} />
                      </div>
                    )}
                    <div className="flex-1 min-w-0">
                      <p className="text-xs font-semibold text-slate-700 truncate" title={safeText(p.name)}>{safeText(p.name) || '-'}</p>
                      <p className="text-[10px] text-slate-400 font-mono">{safeText(p.product_code) || '-'}</p>
                      <p className="text-[11px] text-slate-500 mt-1">
                        <span className="font-semibold text-brand-green">{formatCurr(Number(p.selling_price || 0))}</span>
                        <span className="mx-1 text-slate-300">|</span>
                        <span>Stock: <strong className={stock > 0 ? 'text-slate-600' : 'text-brand-red'}>{stock}</strong></span>
                      </p>
                    </div>
                    <button
                      onClick={() => addProductToCart(p)}
                      className="btn-primary px-3 py-1.5 text-xs"
                    >
                      Add
                    </button>
                  </div>
                )
              })}
              {filteredProducts.length === 0 && (
                <div className="text-center py-8 text-slate-400 text-xs">No active products found</div>
              )}
            </div>
          </div>

          {/* RIGHT COLUMN: Invoice Builder (9 cols) */}
          <div className="col-span-12 lg:col-span-8 xl:col-span-9 space-y-6 h-[calc(100vh-170px)] overflow-y-auto pr-1">
            
            {/* Customer & Invoice Info Panel */}
            <div className="card space-y-4 bg-white p-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h3 className="text-sm font-semibold text-slate-800">Customer & Invoice Info</h3>
                {/* Hidden from staff rather than left to fail. Every /sms
                    route is owner-only - the credits come out of the owner's
                    wallet - so a sales assistant who switched this on saved the
                    invoice perfectly well and was then told they were
                    forbidden, with nothing to say which half had failed. */}
                {canSendSms(profile?.role) && (
                <label className="flex cursor-pointer items-center gap-2" title="Text a copy of this invoice to the customer after saving">
                  <span className="text-xs font-semibold text-slate-600">SMS invoice to customer</span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={smsInvoice}
                    onClick={toggleSmsInvoice}
                    className={`relative h-5 w-9 rounded-full transition-colors ${smsInvoice ? 'bg-brand-green' : 'bg-slate-300'}`}
                  >
                    <span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-all ${smsInvoice ? 'left-[1.125rem]' : 'left-0.5'}`} />
                  </button>
                  {smsInvoice && (
                    <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-600">
                      ~{segmentsFor(invoiceSmsText(form.invoice_no, totalPaid, Math.max(0, grandTotal - totalPaid)))} SMS
                    </span>
                  )}
                </label>
                )}
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-end">
                <div>
                  <label className="label" htmlFor="sales-f1">Customer *</label>
                  <div className="flex gap-2">
                    <div className="relative flex-1">
                      <input id="sales-f1"
                        type="text"
                        className="input"
                        value={customerSearch || form.customer_name}
                        onChange={e => {
                          const value = e.target.value
                          const phoneLike = /^[\d+\-\s()]+$/.test(value.trim()) && /\d/.test(value)
                          setCustomerSearch(value)
                          setShowCustomerSuggestions(true)
                          setForm({
                            ...form,
                            customer_id: '',
                            customer_name: phoneLike ? '' : value,
                            customer_phone: phoneLike ? value : '',
                            customer_address: '',
                          })
                        }}
                        onFocus={() => setShowCustomerSuggestions(true)}
                        placeholder="Type customer name or phone..."
                      />
                      {showCustomerSuggestions && customerSuggestions.length > 0 && (
                        <div className="absolute left-0 right-0 top-11 z-30 max-h-56 overflow-y-auto rounded-lg border border-slate-200 bg-white py-1 shadow-lg">
                          {customerSuggestions.map(customer => (
                            <button
                              key={customer.id}
                              type="button"
                              onClick={() => selectCustomer(customer)}
                              className="block w-full px-3 py-2 text-left text-xs hover:bg-neutral-100"
                            >
                              <span className="block font-semibold text-slate-800">{customer.name}</span>
                              <span className="block text-slate-500">{customer.phone || 'No phone'}</span>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={openQuickAddCustomer}
                      className="btn-secondary flex-shrink-0 rounded-full p-2"
                      title="Quick Add Customer"
                    >
                      <Plus size={18} />
                    </button>
                  </div>
                  {form.customer_id && (
                    <p className={`mt-1 text-xs font-semibold ${customerPreviousDue > 0 ? 'text-brand-red' : 'text-slate-500'}`}>
                      Previous Due: {customerDueLoading ? 'Loading...' : formatCurr(customerPreviousDue)}
                    </p>
                  )}
                </div>

                <div>
                  <label className="label" htmlFor="sales-f2">Customer Name</label>
                  <input id="sales-f2"
                    type="text"
                    className="input"
                    value={form.customer_name}
                    onChange={e => {
                      setCustomerSearch(e.target.value)
                      setForm({ ...form, customer_id: '', customer_name: e.target.value })
                    }}
                    placeholder="Customer name"
                  />
                </div>
                <div>
                  <label className="label" htmlFor="sales-f3">Customer Phone</label>
                  <input id="sales-f3"
                    type="text"
                    inputMode="numeric"
                    className={`input ${form.customer_phone && !isValidBdPhone(form.customer_phone) ? 'border-red-500 focus:ring-red-500' : ''}`}
                    value={form.customer_phone}
                    onChange={e => {
                      setCustomerSearch(e.target.value)
                      setForm({ ...form, customer_id: '', customer_phone: e.target.value })
                    }}
                    placeholder="Customer phone"
                  />
                  {form.customer_phone && !isValidBdPhone(form.customer_phone) && (
                    <p className="mt-1 text-xs font-medium text-red-600">{INVALID_PHONE_MESSAGE}</p>
                  )}
                </div>
                <div>
                  <label className="label" htmlFor="sales-f4">Customer Address</label>
                  <input id="sales-f4"
                    type="text"
                    className="input"
                    value={form.customer_address}
                    onChange={e => setForm({ ...form, customer_address: e.target.value })}
                    placeholder="Customer address"
                  />
                </div>

                <div>
                  <label className="label" htmlFor="sales-f5">Invoice No</label>
                  <input id="sales-f5"
                    type="text"
                    className="input bg-white text-slate-500 font-mono cursor-not-allowed"
                    value={form.invoice_no}
                    disabled
                  />
                </div>

                <div>
                  <label className="label" htmlFor="sales-f6">Date</label>
                  <input id="sales-f6"
                    type="date"
                    className="input"
                    value={form.date}
                    onChange={e => setForm({ ...form, date: e.target.value })}
                  />
                </div>
              </div>
            </div>

            {/* Invoice Items Table Panel */}
            <div className="card space-y-4 bg-white p-5">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-slate-800">Invoice Items</h3>
                <button
                  type="button"
                  onClick={clearCart}
                  className="text-brand-red hover:text-red-700 flex items-center gap-1 text-xs font-semibold"
                >
                  <Trash2 size={14} /> Clear Cart
                </button>
              </div>

              <TableScroller className="overflow-x-auto border border-slate-100 rounded-xl">
                <table className="w-full text-xs text-left min-w-[940px]">
                  <thead className="bg-white border-b border-slate-100">
                    <tr>
                      <th className="py-3 px-3 text-slate-500 w-10 text-center">#</th>
                      <th className="py-3 px-3 text-slate-500 w-60">Product Name</th>
                      <th className="py-3 px-3 text-slate-500 text-right w-28">Unit MRP</th>
                      <th className="py-3 px-3 text-slate-500 text-center w-28">Qty</th>
                      <th className="py-3 px-3 text-slate-500 text-right w-28">Subtotal</th>
                      {/* Per unit, not for the line: 2 x 49,900 with 4,990 here
                          takes 9,980 off. "Discount" alone read as the line
                          total. */}
                      <th className="py-3 px-3 text-slate-500 text-right w-32">Unit Discount</th>
                      <th className="py-3 px-3 text-slate-500 text-right w-28">Subtotal</th>
                      <th className="py-3 px-3 text-slate-500 text-center w-32">Status</th>
                      <th className="py-3 px-3 text-center w-14">Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {items.map((item, idx) => {
                      return (
                        <tr key={idx} className="border-b border-slate-50 hover:bg-white/50 transition-colors">
                          <td className="py-3 px-3 text-slate-400 text-center font-medium">{idx + 1}</td>
                          <td className="py-3 px-3">
                            <div className="flex items-center gap-2">
                              {item.image_url ? (
                                <img 
                                  src={item.image_url} loading="lazy" decoding="async" 
                                  alt="" 
                                  className="w-8 h-8 object-cover rounded-md border border-slate-100 flex-shrink-0"
                                  onError={e => ((e.target as HTMLImageElement).style.display = 'none')}
                                />
                              ) : (
                                <div className="w-8 h-8 bg-white rounded-md flex items-center justify-center border border-slate-100 text-slate-300 flex-shrink-0">
                                  <Image size={12} />
                                </div>
                              )}
                              <div className="min-w-0">
                                {/* truncate needs something to truncate
                                    AGAINST. A table cell sizes to its content,
                                    so without this cap the long ones - "Wooden
                                    Dining-HTDH-321-2-Marble Top(Crema Nuova
                                    Premium-Turkey)(8 Seater)" - widened the
                                    column instead of clipping. The full name is
                                    on the title either way. */}
                                <p className="max-w-[260px] truncate px-2 py-0.5 text-xs font-medium text-slate-700" title={item.product_name || '-'}>
                                  {item.product_name || '-'}
                                </p>
                                {item.product_code && (
                                  <span className="text-[10px] text-slate-400 font-mono ml-2 block">{item.product_code}</span>
                                )}
                              </div>
                            </div>
                          </td>
                          <td className="py-3 px-3">
                            <input 
                              type="number" 
                              min="0" 
                              className="input py-1 px-2 text-xs text-right w-full" 
                              value={item.selling_price || ''} 
                              onChange={e => updateItem(idx, 'selling_price', Number(e.target.value))} 
                            />
                          </td>
                          <td className="py-3 px-3">
                            <div className="flex items-center gap-1 justify-center">
                              <button
                                type="button"
                                onClick={() => updateItem(idx, 'qty', Math.max(1, item.qty - 1))}
                                className="w-6 h-6 border border-slate-200 rounded flex items-center justify-center hover:bg-neutral-100 text-slate-500 font-bold transition"
                              >
                                -
                              </button>
                              <input
                                type="number"
                                min="1"
                                className="w-10 border border-slate-200 rounded py-0.5 text-center text-xs focus:outline-none"
                                value={item.qty}
                                onChange={e => updateItem(idx, 'qty', Math.max(1, Number(e.target.value)))}
                              />
                              <button
                                type="button"
                                onClick={() => updateItem(idx, 'qty', item.qty + 1)}
                                className="w-6 h-6 border border-slate-200 rounded flex items-center justify-center hover:bg-neutral-100 text-slate-500 font-bold transition"
                              >
                                +
                              </button>
                            </div>
                          </td>
                          <td className="py-3 px-3 text-right font-medium text-slate-700">
                            {formatCurr(item.selling_price * item.qty)}
                          </td>
                          <td className="py-3 px-3">
                            {/* Taka or percent, per line. Shopkeepers quote
                                both - "Tk 500 off" and "10% off" - and working
                                the second into the first by hand is where a
                                wrong discount comes from. */}
                            {/* ONE button that flips, not two side by side.
                                Two ate the column and left the number squeezed
                                into a few pixels - a discount you cannot read
                                back is worse than no switch at all. The button
                                shows the unit currently in force. */}
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                title={item.discount_mode === 'pct' ? 'Percent - click for taka' : 'Taka - click for percent'}
                                aria-label={item.discount_mode === 'pct' ? 'Discount in percent, switch to taka' : 'Discount in taka, switch to percent'}
                                onClick={() => updateItem(idx, 'discount_mode', item.discount_mode === 'pct' ? 'amount' : 'pct')}
                                className="h-7 w-7 shrink-0 rounded-md bg-navy-900 text-xs font-bold text-white transition-colors hover:bg-navy-800"
                              >
                                {item.discount_mode === 'pct' ? '%' : '৳'}
                              </button>
                              <input
                                type="number"
                                min="0"
                                max={item.discount_mode === 'pct' ? 100 : undefined}
                                className="input min-w-0 flex-1 py-1 px-2 text-xs text-right"
                                value={discountBoxValue(item)}
                                onChange={e => updateItem(idx, 'discount_input', Number(e.target.value))}
                              />
                            </div>
                          </td>
                          <td className="py-3 px-3 text-right font-medium text-slate-700">
                            {formatCurr(item.total_amount)}
                          </td>
                          <td className="py-3 px-3">
                            <select
                              className="input py-1 px-2 text-xs"
                              value={item.delivery_status}
                              onChange={e => updateItem(idx, 'delivery_status', e.target.value)}
                            >
                              <option value="delivered">Delivered</option>
                              <option value="undelivered">Undelivered</option>
                            </select>
                          </td>
                          <td className="py-3 px-3 text-center">
                            {/* Always offered, including on the only line. It
                                used to be hidden while one row was left, so
                                adding the wrong product first meant there was
                                no way to take it off - the row stayed until
                                something else was added beside it.

                                The last row is emptied rather than removed:
                                the table needs a line to type into, and
                                removing it left the form with nothing at all. */}
                            <button
                              onClick={() => setItems(items.length > 1
                                ? items.filter((_, i) => i !== idx)
                                : [emptyItem()])}
                              className="p-1.5 text-brand-red hover:bg-red-50 rounded-lg transition"
                              title={items.length > 1 ? 'Remove item' : 'Clear this line'}
                            >
                              <Trash2 size={14} />
                            </button>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </TableScroller>

            </div>

            {/* Subtotal, Discount & Save Buttons layout */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div className="card bg-white p-5">
                <div className="grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-slate-100">
                  <div className="py-2 sm:py-0 sm:px-4 first:pl-0">
                    <p className="text-[11px] font-semibold text-slate-500">Previous Due</p>
                    <p className={`mt-2 text-xl font-bold ${customerPreviousDue > 0 ? 'text-brand-red' : 'text-slate-700'}`}>
                      {formatCurr(customerPreviousDue)}
                    </p>
                  </div>
                  <div className="py-2 sm:py-0 sm:px-4">
                    <p className="text-[11px] font-semibold text-slate-500">Current Invoice Due</p>
                    <p className={`mt-2 text-xl font-bold ${due > 0 ? 'text-brand-red' : 'text-green-600'}`}>
                      {formatCurr(due)}
                    </p>
                  </div>
                  <div className="py-2 sm:py-0 sm:px-4 last:pr-0">
                    <p className="text-[11px] font-semibold text-slate-500">Total Due</p>
                    <p className={`mt-2 text-xl font-bold ${totalCustomerDue > 0 ? 'text-slate-900' : 'text-green-600'}`}>
                      {formatCurr(totalCustomerDue)}
                    </p>
                  </div>
                </div>
              </div>
              {/* Totals panel */}
              <div className="card space-y-3 bg-white p-5 md:sticky md:top-6 md:h-[calc(100vh-50px)] md:overflow-y-auto">
                <div className="flex justify-between items-center text-xs py-1 border-b border-slate-50">
                  <span className="text-slate-500">Subtotal</span>
                  <span className="font-semibold text-slate-800">{formatCurr(subtotal)}</span>
                </div>
                <div className="flex justify-between items-center text-xs py-1 border-b border-slate-50">
                  <span className="text-slate-500">
                    Total Discount
                    {/* What the discount works out to as a share of the bill -
                        Tk 1,200 means nothing without knowing it came off
                        Tk 19,200. Hidden when there is nothing to take a
                        percentage of. */}
                    {subtotal > 0 && totalDiscount > 0 && (
                      <span className="ml-1 text-brand-red">({((totalDiscount / subtotal) * 100).toFixed(2)}%)</span>
                    )}
                  </span>
                  <span className="font-semibold text-brand-red">-{formatCurr(totalDiscount)}</span>
                </div>
                {/* Shown only when there IS one. A row reading "Previous Due
                    Tk 0" on every invoice for every customer who owes nothing
                    teaches the eye to skip the line - and it is the line that
                    matters on the invoices that do carry one. */}
                {previousDuePay > 0 && (
                  <div className="flex justify-between items-center text-xs py-1 border-b border-slate-50">
                    <span className="text-slate-500">Previous Due</span>
                    <span className="font-semibold text-brand-red">+{formatCurr(previousDuePay)}</span>
                  </div>
                )}
                <div className="flex justify-between items-center py-2 border-b border-slate-100">
                  <span className="text-sm font-semibold text-slate-700">Grand Total</span>
                  <span className="text-lg font-bold text-brand-green">{formatCurr(grandTotal)}</span>
                </div>
                <div className="space-y-3 border-b border-slate-100 py-3">
                  <div className="flex items-center justify-between">
                    <p className="text-sm font-bold text-slate-800">Split Payment / Multi-Account Selection</p>
                  </div>
                  <div className="space-y-2">
                    {paymentRows.map((row, index) => (
                      <div key={row.id} className="grid grid-cols-[28px_1fr_120px_32px] items-end gap-2">
                        <div className="flex h-9 w-7 items-center justify-center rounded-md bg-green-50 text-xs font-bold text-brand-green">
                          {index + 1}
                        </div>
                        <div>
                          <span className="label mb-0.5 block">Account</span>
                          <SearchableSelect
                            value={row.account_id}
                            onChange={accountId => updatePaymentRow(row.id, 'account_id', accountId)}
                            options={accounts.map(a => ({ value: a.id, label: a.name }))}
                            placeholder="Select Account"
                          />
                        </div>
                        <label>
                          <span className="label mb-0.5">Amount</span>
                          <input
                            type="number"
                            min="0"
                            className="input h-9 py-1 text-right text-xs"
                            value={row.amount || ''}
                            placeholder="0"
                            onChange={e => updatePaymentRow(row.id, 'amount', Number(e.target.value))}
                          />
                        </label>
                        <button
                          type="button"
                          onClick={() => removePaymentRow(row.id)}
                          className="mb-0.5 flex h-9 w-8 items-center justify-center rounded-md border border-red-100 bg-red-50 text-brand-red hover:bg-red-100"
                          title="Remove payment method"
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={() => setPaymentRows(current => [...current, emptyPaymentRow()])}
                    className="btn-secondary h-10 w-full justify-center text-xs"
                  >
                    <Plus size={15} /> Add Payment Method
                  </button>
                </div>

                <div className="space-y-2 py-2">
                  <div className="flex justify-between rounded-lg bg-white px-3 py-2 text-sm font-bold text-slate-800">
                    <span>Total Bill</span>
                    <span>{formatCurr(grandTotal)}</span>
                  </div>
                  <div className="flex justify-between rounded-lg bg-green-50 px-3 py-2 text-sm font-bold text-brand-green">
                    <span>Total Paid</span>
                    <span>{formatCurr(totalPaid)}</span>
                  </div>
                  <div className={`flex justify-between rounded-lg px-3 py-2 text-sm font-bold ${due > 0 ? 'bg-red-50 text-brand-red' : 'bg-neutral-100 text-navy-900'}`}>
                    <span>Due Amount</span>
                    <span>{formatCurr(due)}</span>
                  </div>
                </div>

                <div className="space-y-2 pt-3">
                  <button
                    onClick={() => save(false)}
                    className="btn-primary w-full justify-center py-2.5"
                  >
                    <Save size={16} /> {editingSale ? t('common_update') : 'Sale'}
                  </button>
                  {/* Parks the invoice as it stands - no validation, because an
                      unfinished invoice is the whole point of the button. It is
                      hidden while editing a real sale: that one is already
                      saved, and a draft of it would be a second copy. */}
                  {!editingSale && (
                    <button
                      onClick={saveAsDraft}
                      disabled={savingDraft}
                      className="btn-secondary w-full justify-center py-2.5 disabled:cursor-not-allowed disabled:opacity-50"
                      title="Save this invoice and finish it later"
                    >
                      <Save size={16} /> {savingDraft ? 'Saving...' : draftId ? 'Update Draft' : 'Draft Invoice'}
                    </button>
                  )}
                </div>
              </div>
            </div>
            
          </div>
        </div>
      ) : (
        /* HISTORY MODE VIEW (Original list representation) */
        <div className="flex min-h-0 flex-1 flex-col">
          <div className="mb-4 flex flex-shrink-0 flex-wrap gap-3">
            <div className="relative flex-1">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={16} />
              <input 
                value={search} 
                onChange={e => setSearch(e.target.value)} 
                placeholder={t('sales_searchPlaceholder')} 
                className="input pl-9" 
              />
            </div>
            <div className="relative w-full sm:w-[190px]">
              <Calendar className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={15} />
              <select
                value={ledgerDateFilter}
                onChange={e => selectLedgerDateFilter(e.target.value as LedgerDateFilter)}
                className="input h-10 appearance-none pl-9 pr-9 text-xs font-semibold text-slate-600 shadow-sm"
                aria-label="Filter by Date"
              >
                {ledgerDateFilterOptions.map(option => (
                  <option key={option.key} value={option.key}>
                    {option.label}
                  </option>
                ))}
              </select>
              <ChevronDown className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-slate-400" size={15} />
              {ledgerDateFilter === 'custom' && (
                <div className="absolute right-0 top-[calc(100%+0.5rem)] z-30 w-[330px] rounded-lg border border-slate-200 bg-white p-3 shadow-lg">
                  <div className="grid grid-cols-2 gap-2">
                    <label className="text-xs font-semibold text-slate-500">
                      <span className="mb-1 block">Start Date</span>
                      <input
                        type="date"
                        className="input h-9 py-1 text-xs"
                        value={customDateFrom}
                        onChange={e => setCustomDateFrom(e.target.value)}
                      />
                    </label>
                    <label className="text-xs font-semibold text-slate-500">
                      <span className="mb-1 block">End Date</span>
                      <input
                        type="date"
                        className="input h-9 py-1 text-xs"
                        value={customDateTo}
                        onChange={e => setCustomDateTo(e.target.value)}
                      />
                    </label>
                  </div>
                </div>
              )}
            </div>
            <div className="inline-flex items-center rounded-lg border border-slate-200 bg-white p-1 shadow-sm">
              {deliveryFilterOptions.map(option => (
                <button
                  key={option.key}
                  type="button"
                  onClick={() => setDeliveryFilter(option.key)}
                  className={`min-w-[76px] rounded-md px-3 py-1.5 text-xs font-semibold transition ${
                    deliveryFilter === option.key
                      ? option.key === 'pending'
                        ? 'bg-brand-orange-soft text-brand-orange'
                        : option.key === 'partial'
                          ? 'bg-slate-100 text-slate-700'
                          : option.key === 'delivered'
                            ? 'bg-green-100 text-green-700'
                            : 'bg-slate-800 text-white'
                      : 'text-slate-500 hover:bg-neutral-100 hover:text-slate-700'
                  }`}
                >
                  {option.label}
                </button>
              ))}
            </div>
            {/* Invoice by invoice, or line by line. The second view is what
                the Sales History page used to be: it belongs here, because it
                answers a question about this ledger rather than its own. */}
            <div className="inline-flex items-center rounded-lg border border-slate-200 bg-white p-1 shadow-sm">
              {([['invoice', t('sales_viewInvoice', 'Invoice wise')], ['product', t('sales_viewProduct', 'Product wise')]] as const).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  role="tab"
                  aria-selected={ledgerView === key}
                  onClick={() => setLedgerView(key)}
                  className={`min-w-[96px] rounded-md px-3 py-1.5 text-xs font-semibold transition ${
                    ledgerView === key ? 'bg-slate-800 text-white' : 'text-slate-500 hover:bg-neutral-100 hover:text-slate-700'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            <div className="card px-4 py-2 text-sm min-w-fit flex items-center bg-white shadow-sm border border-slate-100">
              {ledgerView === 'invoice' ? (
                <>{t('sales_countInvoices', 'Invoices')}:&nbsp;<strong className="text-slate-800">{filteredSales.length}</strong></>
              ) : (
                <>{t('purchase_colQty')}:&nbsp;<strong className="text-slate-800">{ledgerProductTotals.qty}</strong></>
              )}
            </div>
            <div className="card px-4 py-2 text-sm min-w-fit flex items-center bg-white shadow-sm border border-slate-100">
              {t('sales_totalSales')}&nbsp;
              <strong className="text-brand-green">
                {formatCurr(ledgerView === 'invoice' ? filteredSalesTotal : ledgerProductTotals.amount)}
              </strong>
            </div>
          </div>

          {ledgerView === 'product' && (
            <div className="card min-h-0 flex-1 overflow-auto p-0 bg-white">
              <table className="w-full min-w-[960px] text-xs">
                <thead className="table-header">
                  <tr className="border-b border-slate-100 bg-white/55">
                    <th className="whitespace-nowrap px-3 py-2 text-left">Invoice</th>
                    <th className="whitespace-nowrap px-3 py-2 text-left">{t('sales_colDate')}</th>
                    <th className="px-3 py-2 text-left">{t('sales_colCustomerName', 'Customer name')}</th>
                    <th className="whitespace-nowrap px-3 py-2 text-left">{t('common_phone')}</th>
                    <th className="whitespace-nowrap px-3 py-2 text-left">{t('rlg_colCode')}</th>
                    <th className="px-3 py-2 text-left">{t('purchase_colProduct')}</th>
                    <th className="whitespace-nowrap px-3 py-2 text-right">{t('purchase_colQty')}</th>
                    <th className="whitespace-nowrap px-3 py-2 text-right">Rate</th>
                    <th className="whitespace-nowrap px-3 py-2 text-right">{t('sales_colTotal')}</th>
                    <th className="whitespace-nowrap px-3 py-2 text-center">Delivery</th>
                  </tr>
                </thead>
                <tbody>
                  {productRowsShown.visible.map(row => (
                    <tr key={row.id} className="table-row border-b border-slate-100 align-top hover:bg-white/50">
                      <td className="whitespace-nowrap px-3 py-2 font-mono">{row.invoiceNo || <NoValue />}</td>
                      <td className="whitespace-nowrap px-3 py-2">{formatDate(row.date)}</td>
                      <td className="max-w-[180px] break-words px-3 py-2 font-medium text-slate-700">{row.customer || '-'}</td>
                      <td className="whitespace-nowrap px-3 py-2 text-slate-500">{row.phone || <NoValue />}</td>
                      <td className="whitespace-nowrap px-3 py-2 text-slate-500">{row.code || <NoValue />}</td>
                      {/* Bounded, as on the purchase side: one long product
                          name must not stretch the table and push the money
                          column off the right-hand edge. */}
                      <td className="max-w-[260px] break-words px-3 py-2 font-medium text-slate-800">{row.name}</td>
                      <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{row.qty}</td>
                      <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums text-slate-700">{formatCurr(row.rate)}</td>
                      <td className="whitespace-nowrap px-3 py-2 text-right font-semibold tabular-nums text-brand-green">{formatCurr(row.total)}</td>
                      <td className="whitespace-nowrap px-3 py-2 text-center">
                        <span className={`rounded px-2 py-1 text-xs font-medium ${
                          row.delivery === 'delivered' ? 'bg-green-100 text-green-700' :
                          row.delivery === 'partial' ? 'bg-slate-100 text-slate-700' :
                          'bg-brand-orange-soft text-brand-orange'
                        }`}>
                          {row.delivery === 'delivered' ? 'Delivered' : row.delivery === 'partial' ? 'Partial' : 'Pending'}
                        </span>
                      </td>
                    </tr>
                  ))}
                  {ledgerProductRows.length === 0 && (
                    <tr>
                      <td colSpan={10} className="py-10 text-center text-slate-400">{t('sales_noSales')}</td>
                    </tr>
                  )}
                  {productRowsShown.hasMore && (
                    <tr ref={productRowsShown.sentinelRef as unknown as React.Ref<HTMLTableRowElement>}>
                      <td colSpan={10} className="py-4 text-center text-sm text-slate-400">
                        {productRowsShown.visibleCount.toLocaleString()} of {productRowsShown.total.toLocaleString()} shown
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          )}

          <div className={`card min-h-0 flex-1 overflow-y-auto overflow-x-hidden p-0 bg-white ${ledgerView === 'product' ? 'hidden' : ''}`}>
            <table className="w-full table-fixed text-xs whitespace-nowrap">
              <colgroup>
                <col style={{ width: '2%' }} />
                <col style={{ width: '3%' }} />
                <col style={{ width: '7%' }} />
                <col style={{ width: '7%' }} />
                <col style={{ width: '10%' }} />
                <col style={{ width: '8%' }} />
                <col style={{ width: '6.5%' }} />
                <col style={{ width: '6%' }} />
                <col style={{ width: '7%' }} />
                <col style={{ width: '8%' }} />
                <col style={{ width: '5.5%' }} />
                <col style={{ width: '6.5%' }} />
                <col style={{ width: '7.5%' }} />
                <col style={{ width: '5%' }} />
                <col style={{ width: '5.5%' }} />
                <col style={{ width: '5.5%' }} />
              </colgroup>
              <thead className="table-header">
                <tr className="border-b border-slate-100 bg-white/55">
                  <th className="py-2 px-1"></th>
                  <th className="text-left py-2 px-1">#</th>
                  <th className="text-left py-2 px-2">Invoice</th>
                  <th className="text-left py-2 px-2">{t('sales_colDate')}</th>
                  <th className="text-left py-2 px-2">{t('sales_colCustomerName', 'Customer name')}</th>
                  <th className="text-left py-2 px-2">{t('common_phone')}</th>
                  <th className="text-right py-2 px-2">{t('sales_colTotal')}</th>
                  <th className="text-right py-2 px-2">{t('sales_colDiscount', 'Discount')}</th>
                  <th className="text-right py-2 px-2">Subtotal</th>
                  <th className="text-right py-2 px-2">Purchase Amount</th>
                  <th className="text-right py-2 px-2">Profit</th>
                  <th className="text-right py-2 px-2">{t('sales_colPaid')}</th>
                  <th className="text-left py-2 px-2">{t('sales_colAccount')}</th>
                  <th className="text-right py-2 px-2">{t('sales_colDue')}</th>
                  <th className="text-center py-2 px-2">Delivery</th>
                  <th className="py-2 px-2 text-center whitespace-nowrap">Actions</th>
                </tr>
              </thead>
              <tbody>
                {ledgerRows.visible.map((s, index) => {
                  const status = deliveryStatus(s)
                  const purchaseAmount = salePurchaseAmount(s)
                  const profit = saleProfit(s)
                  const grossTotal = saleGrossTotal(s)
                  const subtotalAfterDiscount = saleSubtotalAfterDiscount(s)
                  const missingPurchaseAmount = saleHasMissingPurchaseAmount(s)
                  return (
                    <React.Fragment key={s.id}>
                  <tr className={`table-row border-b border-slate-100 transition-colors ${missingPurchaseAmount ? 'bg-brand-blue-soft hover:bg-brand-blue-soft/70' : 'hover:bg-white/50'}`}>
                    <td className="py-2 px-1 text-center">
                      <button
                        onClick={() => setExpandedSaleId(expandedSaleId === s.id ? null : s.id)}
                        className="p-1 text-slate-400 hover:text-slate-700"
                        title="Delivery details"
                      >
                        {expandedSaleId === s.id ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                      </button>
                    </td>
                    <td className="py-2 px-1 text-slate-400">{index + 1}</td>
                    <td className="py-2 px-2 font-mono truncate" title={safeText(s.invoice_no) || '-'}>{safeText(s.invoice_no) || <NoValue />}</td>
                    <td className="py-2 px-2">{formatDate(s.date)}</td>
                    <td className="py-2 px-2 font-medium text-slate-700 truncate" title={safeText(s.customer_name) || '-'}>
                      {safeText(s.customer_name) || '-'}
                    </td>
                    <td className="py-2 px-2 text-slate-500 truncate" title={s.customer_phone || '-'}>{s.customer_phone || <NoValue />}</td>
                    <td className="py-2 px-2 text-right font-medium text-slate-700">{formatCurr(grossTotal)}</td>
                    {/* Red: a discount is money given away, the same as any
                        other outflow on this page. */}
                    <td className="py-2 px-2 text-right text-brand-red">{formatCurr(saleDiscount(s))}</td>
                    <td className="py-2 px-2 text-right font-semibold text-brand-green">{formatCurr(subtotalAfterDiscount)}</td>
                    <td className="py-2 px-2 text-right font-medium text-slate-700">
                      {showLedgerFinancials ? (purchaseAmount > 0 ? formatCurr(purchaseAmount) : <ZeroAmount />) : '****'}
                    </td>
                    <td className={`py-2 px-2 text-right font-bold ${profit === null ? 'text-slate-400' : profit >= 0 ? 'text-green-600' : 'text-brand-red'}`}>
                      {showLedgerFinancials ? (profit === null ? '-' : formatCurr(profit)) : '****'}
                    </td>
                    <td className="py-2 px-2 text-right text-brand-green font-medium">{formatCurr(Number(s.paid_amount || 0))}</td>
                    <td className="py-2 px-2 text-slate-500 truncate" title={saleAccountDisplay(s)}>{saleAccountDisplay(s)}</td>
                    <td className="py-2 px-2 text-right text-brand-red font-semibold">{s.due_amount > 0 ? formatCurr(s.due_amount) : <ZeroAmount />}</td>
                    <td className="py-2 px-2 text-center">
                      {/* Amber is the app's "still waiting" colour - see the
                          brand palette and .badge-orange, which every other
                          pending badge goes through. This one was left on Info
                          blue, so the same word was a different colour here
                          than three hundred lines below on the item rows. */}
                      <span className={`text-xs px-2 py-1 rounded font-medium ${
                        status === 'delivered' ? 'bg-green-100 text-green-700' :
                        status === 'partial' ? 'bg-slate-100 text-slate-700' :
                        'bg-brand-orange-soft text-brand-orange'
                      }`}>
                        {status === 'delivered' ? 'Delivered' : status === 'partial' ? 'Partial' : 'Pending'}
                      </span>
                      <div className="text-[11px] text-slate-400 mt-1">
                        {saleDeliveredQty(s)} / {invoiceTotalQty(s)}
                      </div>
                    </td>
                    <td className="py-2 px-2 text-center whitespace-nowrap">
                      <div className="flex flex-row items-center justify-center gap-1.5 whitespace-nowrap">
                        <button 
                          onClick={() => { setSelectedSale(s); setShowInvoice(true) }} 
                          className="text-slate-400 hover:text-slate-700 p-1"
                        >
                          <Printer size={14} />
                        </button>
                        <button 
                          title={t('common_edit')} 
                          onClick={() => editSale(s)} 
                          className="p-1 text-slate-400 hover:text-slate-700"
                        >
                          <Pencil size={14} />
                        </button>
                        <button 
                          title={t('common_delete')} 
                          onClick={() => deleteSale(s)} 
                          className="p-1 text-slate-400 hover:text-brand-red"
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </td>
                  </tr>
                      {expandedSaleId === s.id && (
                        <tr>
                          <td colSpan={16} className="bg-white px-3 py-0">
                            <div className="my-3 overflow-hidden border-2 border-brand-blue bg-white shadow-sm">
                              <div className="flex items-center justify-between border-b border-slate-100 bg-white px-4 py-3">
                                <h4 className="flex items-center gap-2 text-xs font-bold uppercase text-slate-800">
                                  <Truck size={15} className="text-slate-700" /> ORDER ITEMS
                                </h4>
                                <button
                                  onClick={() => setExpandedSaleId(null)}
                                  className="p-1 text-slate-400 hover:text-slate-700"
                                  title="Collapse"
                                >
                                  <ChevronUp size={14} />
                                </button>
                              </div>

                              <TableScroller className="overflow-x-auto">
                                <table className="w-full min-w-[1120px] text-xs">
                                  <thead className="bg-white text-[11px] uppercase text-slate-600">
                                    <tr>
                                      <th className="text-left py-3 px-4 w-[280px]">Product</th>
                                      <th className="text-right py-3 px-3">Price (৳)</th>
                                      <th className="text-right py-3 px-3">Discount (৳)</th>
                                      <th className="text-center py-3 px-3">Ordered</th>
                                      <th className="text-right py-3 px-3">TOTAL (৳)</th>
                                      <th className="text-right py-3 px-3">Purchase Rate (৳)</th>
                                      <th className="text-right py-3 px-3">Profit (৳)</th>
                                      <th className="text-center py-3 px-3">Status</th>
                                      <th className="text-left py-3 px-3">Delivery Date</th>
                                      <th className="text-center py-3 px-3">Note</th>
                                      <th className="text-center py-3 px-4">Action</th>
                                    </tr>
                                  </thead>
                                  <tbody>
                                    {(s.sale_items || []).map((item: any) => {
                                      const itemPending = pendingQty(item)
                                      const imageUrl = itemImageUrl(item)
                                      const profit = itemProfit(item)
                                      const latestDeliveryDate = itemLatestDeliveryDate(item)
                                      return (
                                        <tr key={item.id} className="border-t border-slate-100 align-middle">
                                          <td className="py-4 px-4">
                                            <div className="flex items-center gap-3">
                                              <div className="h-12 w-12 flex-shrink-0 overflow-hidden rounded border border-slate-100 bg-white">
                                                {imageUrl ? (
                                                  <img src={imageUrl} alt={item.product_name} className="h-full w-full object-cover" />
                                                ) : (
                                                  <div className="flex h-full w-full items-center justify-center text-slate-300">
                                                    <Image size={18} />
                                                  </div>
                                                )}
                                              </div>
                                              <div className="min-w-0">
                                                <p className="truncate font-bold text-slate-800">{item.product_name}</p>
                                                <p className="mt-1 text-[11px] text-slate-400">{item.product_code || '-'}</p>
                                              </div>
                                            </div>
                                          </td>
                                          <td className="py-4 px-3 text-right font-semibold text-slate-700">{formatCurr(Number(item.selling_price || 0))}</td>
                                          <td className="py-4 px-3 text-right font-semibold text-brand-red">{formatCurr(itemDiscountTotal(item))}</td>
                                          <td className="py-4 px-3 text-center font-semibold text-slate-500">{formatNum(Number(item.qty || 0))}</td>
                                          <td className="py-4 px-3 text-right font-bold text-slate-800">{formatCurr(Number(item.total_amount || 0))}</td>
                                          <td className="py-4 px-3 text-right">
                                            {showLedgerFinancials ? (
                                              <input
                                                type="number"
                                                min="0"
                                                className="input inline-block h-8 w-24 py-1 px-2 text-right text-xs"
                                                value={Number(item.cost_price || 0) || ''}
                                                onChange={e => {
                                                  const nextCost = Number(e.target.value)
                                                  saveStorageValue(costFallbackKey, item.id, nextCost)
                                                  setSales(prev => prev.map(sale => ({
                                                    ...sale,
                                                    sale_items: (sale.sale_items || []).map((saleItem: any) =>
                                                      saleItem.id === item.id ? { ...saleItem, cost_price: nextCost } : saleItem
                                                    )
                                                  })))
                                                }}
                                                onBlur={e => updateSaleItemCost(item.id, Number(e.target.value || 0))}
                                                placeholder="0"
                                              />
                                            ) : (
                                              <span className="font-semibold text-slate-500">****</span>
                                            )}
                                          </td>
                                          <td className={`py-4 px-3 text-right font-bold ${profit === null ? 'text-slate-400' : profit >= 0 ? 'text-green-600' : 'text-brand-red'}`}>
                                            {showLedgerFinancials ? (profit === null ? '-' : formatCurr(profit)) : '****'}
                                          </td>
                                          <td className="py-4 px-3 text-center">
                                            <span className={`inline-flex rounded px-2 py-1 text-xs font-semibold ${
                                              itemPending > 0 ? 'bg-brand-orange-soft text-brand-orange' : 'bg-green-100 text-green-700'
                                            }`}>
                                              {itemPending > 0 ? 'Pending' : 'Delivered'}
                                            </span>
                                          </td>
                                          <td className="py-4 px-3 text-slate-600">
                                            {latestDeliveryDate ? (
                                              <span className="inline-flex items-center gap-1.5">
                                                <Calendar size={13} className="text-slate-400" />
                                                {formatDate(latestDeliveryDate)}
                                              </span>
                                            ) : (
                                              <NoValue />
                                            )}
                                          </td>
                                          <td className="py-4 px-3 text-center text-slate-400"><NoValue /></td>
                                          <td className="py-4 px-4 text-center">
                                            {itemPending > 0 ? (
                                              <button
                                                onClick={() => {
                                                  setDeliveryItem({ ...item, sale_id: s.id, invoice_no: s.invoice_no })
                                                  setDeliveryForm({
                                                    delivery_date: todayISO(),
                                                    delivered_by: profile?.full_name || '',
                                                    delivered_qty: Math.min(1, itemPending),
                                                    notes: ''
                                                  })
                                                  setShowDeliveryModal(true)
                                                }}
                                                className="inline-flex items-center gap-1.5 rounded bg-brand-green px-3 py-2 text-xs font-bold text-white shadow-sm hover:bg-green-700"
                                              >
                                                <Truck size={13} /> Deliver
                                              </button>
                                            ) : (
                                              <span className="text-xs text-slate-400">Done</span>
                                            )}
                                          </td>
                                        </tr>
                                      )
                                    })}
                                  </tbody>
                                </table>
                              </TableScroller>

                              <div className="border-t border-slate-100">
                                <div className="flex items-center justify-between bg-white px-4 py-3">
                                  <h4 className="flex items-center gap-2 text-xs font-bold uppercase text-slate-800">
                                    <Truck size={15} className="text-slate-700" /> DELIVERY DETAILS
                                  </h4>
                                  <ChevronUp size={14} className="text-slate-400" />
                                </div>
                                <table className="w-full text-xs">
                                  <thead className="bg-white text-[11px] uppercase text-slate-600">
                                    <tr>
                                      <th className="text-left py-3 px-4">Date</th>
                                      <th className="text-left py-3 px-4">Product</th>
                                      <th className="text-right py-3 px-4">Delivered Qty</th>
                                      <th className="text-left py-3 px-4">Delivered By</th>
                                      <th className="text-left py-3 px-4">Notes</th>
                                      <th className="py-3 px-4"></th>
                                    </tr>
                                  </thead>
                                  <tbody>
                                    {saleDeliveryRows(s).map((delivery: any) => (
                                      <tr key={delivery.id} className="border-t border-slate-100">
                                        <td className="py-3 px-4">{formatDate(delivery.delivery_date)}</td>
                                        <td className="py-3 px-4 font-medium text-slate-700">{delivery.product_name}</td>
                                        <td className="py-3 px-4 text-right font-bold text-green-600">{delivery.delivered_qty}</td>
                                        <td className="py-3 px-4">{delivery.delivered_by || <NoValue />}</td>
                                        <td className="py-3 px-4 text-slate-500">{delivery.notes || <NoValue />}</td>
                                        {/* A mistyped delivery quantity used to be permanent - the
                                            endpoint existed, nothing called it, and delivery status
                                            stayed wrong for good. */}
                                        <td className="py-3 px-4 text-right">
                                          <button
                                            type="button"
                                            onClick={() => removeDelivery(delivery)}
                                            title="Delete this delivery record"
                                            className="rounded-md border border-red-100 bg-red-50 p-1.5 text-brand-red hover:bg-red-100"
                                          >
                                            <Trash2 size={13} />
                                          </button>
                                        </td>
                                      </tr>
                                    ))}
                                    {saleDeliveryRows(s).length === 0 && (
                                      <tr>
                                        <td colSpan={6} className="py-10 text-center">
                                          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-400">
                                            <Clipboard size={28} />
                                          </div>
                                          <p className="mt-3 text-xs font-medium text-slate-400">No delivery yet</p>
                                        </td>
                                      </tr>
                                    )}
                                  </tbody>
                                </table>
                              </div>
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  )
                })}
                {filteredSales.length === 0 && (
                  <tr>
                    <td colSpan={16} className="text-center py-10 text-slate-400">{t('sales_noSales')}</td>
                  </tr>
                )}
                {/* Draws the next slice 600px before the reader reaches the
                    end. Every sale is already loaded - this only limits how
                    many rows the browser has to lay out at once. */}
                {ledgerRows.hasMore && (
                  <tr ref={ledgerRows.sentinelRef as unknown as React.Ref<HTMLTableRowElement>}>
                    <td colSpan={16} className="py-4 text-center text-sm text-slate-400">
                      {ledgerRows.visibleCount.toLocaleString()} of {ledgerRows.total.toLocaleString()} shown
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <Modal
        isOpen={showDeliveryModal}
        onClose={() => setShowDeliveryModal(false)}
        title="Deliver Product"
        size="sm"
      >
        {deliveryItem && (
          <div className="space-y-4">
            <div className="bg-white p-3 rounded-lg text-sm">
              <p className="font-medium text-slate-700">{deliveryItem.product_name}</p>
              <p className="text-xs text-slate-500 mt-1">
                Ordered: {deliveryItem.qty} | Delivered: {deliveredQty(deliveryItem)} | Pending: {pendingQty(deliveryItem)}
              </p>
              <p className="text-xs text-slate-400 mt-1">Invoice: {deliveryItem.invoice_no}</p>
            </div>

            <div>
              <label className="label" htmlFor="sales-f7">Delivery Date</label>
              <input id="sales-f7"
                type="date"
                className="input"
                value={deliveryForm.delivery_date}
                onChange={e => setDeliveryForm({ ...deliveryForm, delivery_date: e.target.value })}
              />
            </div>

            <div>
              <label className="label" htmlFor="sales-f8">Delivered Quantity</label>
              <input id="sales-f8"
                type="number"
                min="1"
                max={pendingQty(deliveryItem)}
                className="input"
                value={deliveryForm.delivered_qty || ''}
                onChange={e => setDeliveryForm({ ...deliveryForm, delivered_qty: Number(e.target.value) })}
              />
              <p className="text-xs text-slate-500 mt-1">Max: {pendingQty(deliveryItem)}</p>
            </div>

            <div>
              <label className="label" htmlFor="sales-f9">Delivered By</label>
              <input id="sales-f9"
                className="input"
                value={deliveryForm.delivered_by}
                onChange={e => setDeliveryForm({ ...deliveryForm, delivered_by: e.target.value })}
                placeholder="Name"
              />
            </div>

            <div>
              <label className="label" htmlFor="sales-f10">Notes</label>
              <textarea id="sales-f10"
                className="input"
                rows={2}
                value={deliveryForm.notes}
                onChange={e => setDeliveryForm({ ...deliveryForm, notes: e.target.value })}
              />
            </div>

            <div className="flex gap-2 pt-2">
              <button onClick={saveDelivery} className="btn-primary flex-1 justify-center">
                <Truck size={16} /> Confirm Delivery
              </button>
              <button onClick={() => setShowDeliveryModal(false)} className="btn-secondary flex-1 justify-center">
                {t('common_cancel')}
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* QUICK ADD CUSTOMER MODAL */}
      <Modal 
        isOpen={showQuickAddCustomer} 
        onClose={closeQuickAddCustomer} 
        title="Quick Add Customer" 
        size="sm"
      >
        <form className="space-y-4" onSubmit={handleAddCustomer} noValidate>
          <div>
            <label className="label" htmlFor="sales-f11">Customer Name *</label>
            <input id="sales-f11"
              type="text"
              className={quickCustomerInputClass('name')}
              value={quickCustomerForm.name}
              required
              aria-invalid={!!quickCustomerErrors.name}
              onChange={e => {
                clearQuickCustomerError('name')
                setQuickCustomerForm({ ...quickCustomerForm, name: e.target.value })
              }}
              placeholder="e.g. John Doe"
            />
            {quickCustomerErrors.name && <p className="mt-1 text-xs font-medium text-red-600">{quickCustomerErrors.name}</p>}
          </div>
          <div>
            <label className="label" htmlFor="sales-f12">Phone Number *</label>
            <input id="sales-f12"
              type="text"
              className={quickCustomerInputClass('phone')}
              value={quickCustomerForm.phone}
              required
              aria-invalid={!!quickCustomerErrors.phone}
              onChange={e => {
                clearQuickCustomerError('phone')
                setQuickCustomerForm({ ...quickCustomerForm, phone: e.target.value })
              }}
              placeholder="e.g. 01700000000"
            />
            {quickCustomerErrors.phone && <p className="mt-1 text-xs font-medium text-red-600">{quickCustomerErrors.phone}</p>}
          </div>
          <div>
            <label className="label" htmlFor="sales-f13">Address</label>
            <textarea id="sales-f13"
              className="input h-16"
              value={quickCustomerForm.address}
              onChange={e => setQuickCustomerForm({ ...quickCustomerForm, address: e.target.value })}
              placeholder="e.g. Dhaka, Bangladesh"
            />
          </div>
          <div className="flex gap-2 pt-2">
            <button type="submit" className="btn-primary flex-1 justify-center">
              Add Customer
            </button>
            <button 
              type="button"
              onClick={closeQuickAddCustomer} 
              className="btn-secondary flex-1 justify-center"
            >
              Cancel
            </button>
          </div>
        </form>
      </Modal>


      {/* QUICK ADD PRODUCT MODAL */}
      <Modal
        isOpen={showQuickAddProduct}
        onClose={() => setShowQuickAddProduct(false)}
        title="Add New Product"
        size="lg"
      >
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="label" htmlFor="sales-f14">Code *</label>
              <input id="sales-f14"
                type="text"
                className="input"
                value={quickProductForm.product_code}
                onChange={e => setQuickProductForm({ ...quickProductForm, product_code: e.target.value })}
                placeholder="e.g., SKU-001"
              />
            </div>
            <div>
              <label className="label" htmlFor="sales-f15">Product Name *</label>
              <input id="sales-f15"
                type="text"
                className="input"
                value={quickProductForm.name}
                onChange={e => setQuickProductForm({ ...quickProductForm, name: e.target.value })}
                placeholder="e.g., Wooden Chair"
              />
            </div>
          </div>

          <div>
            <label className="label" htmlFor="sales-f16">Image Link</label>
            <input id="sales-f16"
              type="url"
              className="input"
              value={quickProductForm.image_url}
              onChange={e => setQuickProductForm({ ...quickProductForm, image_url: e.target.value })}
              placeholder="https://example.com/image.jpg"
            />
            {quickProductForm.image_url && (
              <img
                src={quickProductForm.image_url}
                alt="Preview"
                className="h-20 w-20 object-cover rounded mt-2 border border-slate-200"
                onError={e => ((e.target as HTMLImageElement).style.display = 'none')}
              />
            )}
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="label" htmlFor="sales-f17">Supplier *</label>
              <select id="sales-f17"
                className="input"
                value={quickProductForm.supplier_id}
                onChange={e => setQuickProductForm({ ...quickProductForm, supplier_id: e.target.value })}
              >
                <option value="">Select a supplier</option>
                {suppliers.map(supplier => (
                  <option key={supplier.id} value={supplier.id}>
                    {supplier.company_name || supplier.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="label" htmlFor="sales-f18">Category</label>
              <input id="sales-f18"
                type="text"
                className="input"
                value={quickProductForm.category}
                onChange={e => setQuickProductForm({ ...quickProductForm, category: e.target.value })}
                placeholder="e.g., Bed, Sofa, Chair"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="label" htmlFor="sales-f19">DP Rate (Cost)</label>
              <input id="sales-f19"
                type="number"
                min="0"
                step="0.01"
                className="input"
                value={quickProductForm.cost_price || ''}
                onChange={e => setQuickProductForm({ ...quickProductForm, cost_price: Number(e.target.value) })}
                placeholder="0.00 (optional)"
              />
            </div>
            <div>
              <label className="label" htmlFor="sales-f20">DP Discount (%)</label>
              <input id="sales-f20"
                type="number"
                min="0"
                max="100"
                step="0.01"
                className="input"
                value={quickProductForm.dp_discount || ''}
                onChange={e => setQuickProductForm({ ...quickProductForm, dp_discount: Number(e.target.value) })}
                placeholder="0"
              />
            </div>
            <div>
              <label className="label" htmlFor="sales-f21">MRP (Selling)</label>
              <input id="sales-f21"
                type="number"
                min="0"
                step="0.01"
                className="input"
                value={quickProductForm.selling_price || ''}
                onChange={e => setQuickProductForm({ ...quickProductForm, selling_price: Number(e.target.value) })}
                placeholder="0.00 (optional)"
              />
            </div>
            <div>
              <label className="label" htmlFor="sales-f22">MRP Discount (%)</label>
              <input id="sales-f22"
                type="number"
                min="0"
                max="100"
                step="0.01"
                className="input"
                value={quickProductForm.mrp_discount || ''}
                onChange={e => setQuickProductForm({ ...quickProductForm, mrp_discount: Number(e.target.value) })}
                placeholder="0"
              />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-4">
            <div>
              <label className="label" htmlFor="sales-f23">Opening Qty</label>
              <input id="sales-f23"
                type="number"
                min="0"
                className="input"
                value={quickProductForm.opening_qty || ''}
                onChange={e => setQuickProductForm({ ...quickProductForm, opening_qty: Number(e.target.value) })}
                placeholder="0"
              />
            </div>
            <div>
              <label className="label" htmlFor="sales-f24">Size</label>
              <input id="sales-f24"
                type="text"
                className="input"
                value={quickProductForm.size}
                onChange={e => setQuickProductForm({ ...quickProductForm, size: e.target.value })}
                placeholder="e.g., 45x50cm"
              />
            </div>
            <div>
              <label className="label" htmlFor="sales-f25">Weight</label>
              <input id="sales-f25"
                type="text"
                className="input"
                value={quickProductForm.weight}
                onChange={e => setQuickProductForm({ ...quickProductForm, weight: e.target.value })}
                placeholder="e.g., 5kg"
              />
            </div>
          </div>

          <div className="flex gap-2 pt-4">
            <button onClick={handleAddProduct} className="btn-primary flex-1 justify-center">
              <Plus size={16} /> Add Product
            </button>
            <button
              onClick={() => {
                setShowQuickAddProduct(false)
                setQuickProductForm({ product_code: '', name: '', image_url: '', category: '', supplier_id: '', cost_price: 0, dp_discount: 0, selling_price: 0, mrp_discount: 0, opening_qty: 0, size: '', weight: '' })
              }}
              className="btn-secondary flex-1 justify-center"
            >
              Cancel
            </button>
          </div>
        </div>
      </Modal>

      {/* PRINT INVOICE PREVIEW MODAL */}
      <Modal isOpen={showInvoice} onClose={() => setShowInvoice(false)} title={t('sales_invoicePreview')} size="xl">
        {selectedSale && (
          <>
            <div ref={invoiceRef} className="invoice-print-page sales-invoice-print-page bg-white text-slate-950">
              <div className="invoice-print-inner sales-invoice-print-inner">
                <h2 className="m-0 text-center text-[24px] font-normal leading-none text-slate-950">Invoice Bill</h2>
                <div className="relative border-b border-slate-400">
                  <div className="absolute -left-1 -top-5">
                    {business?.logo_url ? (
                      <img
                        src={business.logo_url}
                        alt={business?.name_en || t('appName')}
                        className="h-20 w-20 object-contain"
                      />
                    ) : (
                      <div className="h-20 w-20 flex items-center justify-center text-slate-950 text-[18px]">
                        Logo
                      </div>
                    )}
                  </div>
                  <div className="mx-auto max-w-[6.8in] text-center">
                    <h1 className="text-[42px] font-bold leading-none tracking-normal text-slate-950">
                      {lang === 'bn' ? business?.name_bn || business?.name_en || t('appName') : business?.name_en || business?.name_bn || t('appName')}
                    </h1>
                    {/* The business address and the phone/email line both used to
                        be whitespace-nowrap, so a long address ran off the paper
                        instead of taking a second line. They are centred, so a
                        wrapped line still reads correctly. */}
                    <div className="mt-2 pt-1 text-[17px] italic leading-tight text-slate-700">
                      <p className="break-words">{business?.address ? `Address: ${business.address}` : 'Where Quality Meets Style'}</p>
                      {(business?.phone || business?.email) && (
                        <p className="break-words">
                          {business?.phone ? `Phone : ${business.phone}` : ''}
                          {business?.phone && business?.email ? ' , ' : ''}
                          {business?.email ? `Gmail : ${business.email}` : ''}
                        </p>
                      )}
                    </div>
                  </div>
                </div>

                {/* The gutter is unchanged. The overflow came from
                    whitespace-nowrap on the address line: it made that line's
                    minimum width the whole string, so the left column grew until
                    the address ran under the Date. Dropping it lets the address
                    take two or three lines instead. minmax(0,1fr) is belt and
                    braces - a grid track's default minimum is its content, so
                    this stops any future long field widening the column again. */}
                <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-28 pb-1.5 pt-3 text-[16px] leading-tight">
                  <div className="min-w-0 space-y-1">
                    <p className="break-words"><span className="font-bold">{invoiceLabels.customerName}:</span> {safeText(selectedSale.customer_name) || '-'}</p>
                    <p><span className="font-bold">{invoiceLabels.mobile}:</span> {safeText(selectedSale.customer_phone) || '-'}</p>
                    {/* Wraps onto as many lines as it needs. break-words so an
                        unbroken run - a long post code or an email typed into the
                        address - splits rather than pushing the column wide again. */}
                    <p className="break-words"><span className="font-bold">{invoiceLabels.address}:</span> {selectedSaleCustomerAddress || invoiceLabels.noAddress}</p>
                  </div>
                  {(() => {
                    const seller = saleSeller(selectedSale)
                    // shrink-0 so the seller block keeps its width whatever the
                    // address does - the address column is the one that gives.
                    return (
                      <div className="w-[255px] shrink-0 space-y-2">
                        <p><span className="font-bold">{invoiceLabels.sellerName}:</span> {safeText(seller?.full_name) || '-'}</p>
                        <p><span className="font-bold">{invoiceLabels.sellerPhone}:</span> {safeText(seller?.phone) || '-'}</p>
                        <p><span className="font-bold">{invoiceLabels.date}:</span> <span className="whitespace-nowrap">{formatInvoiceDateTime(selectedSale.created_at || selectedSale.date)}</span></p>
                      </div>
                    )
                  })()}
                </div>

                <table className="mt-3 w-full text-[12px] border border-slate-600">
                  <thead>
                    <tr className="bg-white">
                      <th className="border border-slate-600 py-1 px-1 w-8">#</th>
                      <th className="border border-slate-600 py-1 px-2 text-center min-w-0">{invoiceLabels.productName}</th>
                      <th className="border border-slate-600 py-1 px-1 text-center w-20">Unit MRP</th>
                      <th className="border border-slate-600 py-1 px-1 text-center w-12">Qty</th>
                      <th className="border border-slate-600 py-1 px-1 text-center w-24">Subtotal</th>
                      <th className="border border-slate-600 py-1 px-1 text-center w-20">Unit Discount</th>
                      <th className="border border-slate-600 py-1 px-2 text-center w-24">Subtotal</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(selectedSale.sale_items || []).map((item: any, index: number) => {
                      const qty = Number(item.qty || 0)
                      const unitMrp = Number(item.selling_price || 0)
                      const unitSubtotal = Number(item.actual_price ?? item.selling_price ?? 0)
                      const totalValue = unitMrp * qty
                      const discountTotal = Math.max(0, unitMrp - unitSubtotal) * qty
                      const subtotal = Number(item.total_amount ?? unitSubtotal * qty)

                      return (
                        <tr key={item.id || `${item.product_code}-${index}`}>
                          <td className="border border-slate-600 py-1 px-1 text-center align-top">{formatNum(index + 1)}.</td>
                          <td className="border border-slate-600 py-1 px-2 align-top">
                            <p className="font-medium">{safeText(item.product_name) || '-'}</p>
                          </td>
                          <td className="border border-slate-600 py-1 px-1 text-right align-top">{formatCurr(unitMrp)}</td>
                          <td className="border border-slate-600 py-1 px-1 text-center align-top">{formatNum(qty)}</td>
                          <td className="border border-slate-600 py-1 px-1 text-right align-top">{formatCurr(totalValue)}</td>
                          <td className="border border-slate-600 py-1 px-1 text-right align-top">{formatCurr(discountTotal > 0 ? discountTotal : 0)}</td>
                          <td className="border border-slate-600 py-1 px-2 text-right align-top font-semibold">{formatCurr(subtotal)}</td>
                        </tr>
                      )
                    })}
                    <tr className="font-bold">
                      <td className="border border-slate-600 py-1 px-2 text-center" colSpan={3}>{invoiceLabels.total}</td>
                      <td className="border border-slate-600 py-1 px-1 text-center">{formatNum(invoiceTotalQty(selectedSale))}</td>
                      <td className="border border-slate-600 py-1 px-1 text-right">{formatCurr(invoiceItemSubtotal(selectedSale))}</td>
                      <td className="border border-slate-600 py-1 px-1 text-right">{formatCurr(saleDiscount(selectedSale) > 0 ? saleDiscount(selectedSale) : 0)}</td>
                      <td className="border border-slate-600 py-1 px-2 text-right">{formatCurr(Number(selectedSale.net_amount || 0))}</td>
                    </tr>
                  </tbody>
                </table>

                <div className="grid grid-cols-2 gap-10 mt-3 text-[11px] leading-tight">
                  <div>
                    <div className="space-y-1.5 max-w-sm">
                      <div className="flex justify-between"><span className="font-semibold">{invoiceLabels.previousDue}:</span><span>{formatCurr(selectedSalePreviousDue)}</span></div>
                      <div className="flex justify-between"><span className="font-semibold">Invoice Amount:</span><span>{formatCurr(selectedSaleInvoiceAmount)}</span></div>
                      <div className="border-t border-slate-400 pt-1.5 flex justify-between"><span className="font-bold">{invoiceLabels.totalDue}:</span><span>{formatCurr(selectedSaleTotalDue)}</span></div>
                      <div className="flex justify-between"><span className="font-semibold">Paid Amount:</span><span>{formatCurr(selectedSalePaidAmount)}</span></div>
                      <div className="border-t border-slate-400 pt-1.5 flex justify-between"><span className="font-bold">Current Due:</span><span>{formatCurr(selectedSaleCurrentDue)}</span></div>
                    </div>
                    <div className="mt-3">
                      <p className="font-bold">{invoiceLabels.amountWords}:</p>
                      <p className="mt-1">{amountInWords(Number(selectedSale.net_amount || 0))}</p>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex justify-between"><span>{invoiceLabels.subtotal}</span><span>{formatCurr(invoiceItemSubtotal(selectedSale))}</span></div>
                    <div className="flex justify-between"><span>{invoiceLabels.discount}</span><span>{formatCurr(saleDiscount(selectedSale))}</span></div>
                    <div className="border-t border-slate-400 pt-1.5 flex justify-between font-bold text-[13px]"><span>{invoiceLabels.grandTotal}</span><span>{formatCurr(Number(selectedSale.net_amount || 0))}</span></div>
                    <div className="flex justify-between"><span>{invoiceLabels.paid}</span><span>{formatCurr(Number(selectedSale.paid_amount || 0))}</span></div>
                    <div className="border-t border-slate-400 pt-1.5 flex justify-between font-semibold"><span>{invoiceLabels.due}</span><span>{formatCurr(Number(selectedSale.due_amount || 0))}</span></div>
                    <div className="border-t border-slate-400 pt-1.5 text-[10px]">
                      <span className="font-bold">Payment Info:</span>
                      {selectedSalePaymentRows.length > 0 ? (
                        <div className="mt-1 space-y-0.5">
                          {selectedSalePaymentRows.map((payment: PaymentRow, index: number) => (
                            <div key={payment.id || `${payment.account_id}-${index}`} className="flex justify-between gap-3">
                              <span>{safeText(payment.account_name) || '-'}</span>
                              <span>{formatCurr(payment.amount)}</span>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <span> -</span>
                      )}
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-24 mt-32 text-center text-[11px]">
                  <div>
                    <div className="border-t border-slate-600 mx-8 pt-3 font-semibold">{invoiceLabels.customerSignature}</div>
                  </div>
                  <div>
                    <div className="border-t border-slate-600 mx-8 pt-3 font-semibold">{invoiceLabels.sellerSignature}</div>
                  </div>
                </div>

                <div className="mt-4 text-center text-[11px]">
                  {invoiceLabels.thankYou}
                </div>
              </div>
            </div>
            <button onClick={handlePrint} className="btn-primary w-full justify-center mt-4"><Printer size={16} /> {t('sales_printInvoice')}</button>
          </>
        )}
      </Modal>
    </div>
  )
}
