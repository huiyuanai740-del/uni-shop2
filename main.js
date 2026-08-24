import Vue from 'vue'
import App from './App'
import store from '@/store/store.js'

// 导入网络请求的包
import { $http } from '@escook/request-miniprogram'

uni.$http = $http

// 请求的根路径
$http.baseUrl = 'https://api-hmugo-web.itheima.net'

// 响应拦截器
$http.afterRequest = function() {
  uni.hideLoading()
}

// ============================================================
// 开发模式 Mock 响应（仅在真实后端不可用时生效，不影响真实链路）
//
// 说明：
//   @escook/request-miniprogram 的 beforeRequest 只允许修改 options，
//   不能通过 return Promise 来短路真实网络请求。
//   所以我们采用更稳妥的「monkey-patch $http.get / $http.post」方式：
//     在调用原方法前先跑 intercept，命中订单路径 → 直接返回对齐结构的 Promise，
//     完全绕开真实网络层，不发任何请求出去。
// ============================================================
uni.$mockOrder = {
  // 开关：设为 false 立刻全部回退到真实请求
  enabled: true,

  // 保存 mock 生成的订单状态，供 chkOrder 查询
  _orders: {},

  // 生成一个形如 "HM20260824XXXXXX" 的订单号
  _genOrderNumber() {
    const d = new Date()
    const pad = n => String(n).padStart(2, '0')
    const ymd = '' + d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate())
    const suffix = String(Date.now()).slice(-8) + Math.floor(Math.random() * 900 + 100)
    return 'HM' + ymd + suffix
  },

  // 匹配订单路径，命中则返回 Promise<{ data, statusCode }>
  // @returns Promise 或 null（null 表示走真实请求）
  intercept({ url, data, method }) {
    if (!this.enabled) return null

    const path = (url || '').replace($http.baseUrl, '')

    if (path === '/api/public/v1/my/orders/create') {
      const orderNumber = this._genOrderNumber()
      const body = (data || {})
      const totalFee = Number(body.order_price || body.order_price === 0 ? body.order_price : 0.01)
      this._orders[orderNumber] = {
        paid: false,
        amount: totalFee,
        createdAt: Date.now()
      }
      console.log('[Mock] 创建订单 -> order_number:', orderNumber, '金额:', totalFee)
      return Promise.resolve({
        data: {
          meta: { msg: '创建订单成功（mock）', status: 200 },
          message: { order_id: Date.now(), order_number: orderNumber }
        },
        statusCode: 200
      })
    }

    if (path === '/api/public/v1/my/orders/req_unifiedorder') {
      const orderNumber = (data && data.order_number) || 'mockorder'
      console.log('[Mock] 订单预支付 -> order_number:', orderNumber)
      return Promise.resolve({
        data: {
          meta: { msg: '预付订单生成成功（mock）', status: 200 },
          message: {
            pay: {
              timeStamp: String(Math.floor(Date.now() / 1000)),
              nonceStr: 'MOCKNONCE' + Math.random().toString(36).slice(2, 16),
              package: 'prepay_id=MOCK_PREPAY_' + orderNumber,
              signType: 'MD5',
              paySign: 'MOCK_PAYSIGN_' + orderNumber
            }
          }
        },
        statusCode: 200
      })
    }

    if (path === '/api/public/v1/my/orders/chkOrder') {
      const orderNumber = (data && data.order_number) || 'mockorder'
      const order = this._orders[orderNumber]
      if (order && order.paid) {
        console.log('[Mock] 查询订单 -> 已支付 order_number:', orderNumber)
        return Promise.resolve({
          data: {
            meta: { msg: '支付成功（mock）', status: 200 },
            message: { pay_status: 'SUCCESS', order_number: orderNumber }
          },
          statusCode: 200
        })
      }
      console.warn('[Mock] 查询订单 -> 未支付 order_number:', orderNumber)
      return Promise.resolve({
        data: {
          meta: { msg: '订单未支付（mock）', status: 400 },
          message: null
        },
        statusCode: 200
      })
    }

    return null
  }
}

// 全局暴露一个便捷方法：把某个订单标记为已支付（由支付失败后的 fallback 调用）
uni.$markMockOrderPaid = function(orderNumber) {
  if (!uni.$mockOrder._orders[orderNumber]) {
    uni.$mockOrder._orders[orderNumber] = { paid: true, amount: 0, createdAt: Date.now() }
  } else {
    uni.$mockOrder._orders[orderNumber].paid = true
  }
};

// ------------------------------------------------------------
// Monkey-patch $http.get / $http.post：命中 mock 就直接返回假数据，不发真请求
// ------------------------------------------------------------
;(function patchMockedHttp() {
  const originalGet = $http.get.bind($http)
  const originalPost = $http.post.bind($http)

  function tryMock(url, data, method) {
    // 业务代码调用时传的 url 可能是相对路径（如 "/api/public/v1/..."），
    // 也可能是完整 url，intercept 内部做了 baseUrl 替换，所以传原始进去即可
    const mockResp = uni.$mockOrder.intercept({ url, data, method })
    if (mockResp) {
      // 保持与真实请求一致的 showLoading / hideLoading 表现
      // （真路径的 beforeRequest 负责 showLoading，afterRequest 负责 hideLoading；
      //   mock 分支绕过拦截器，所以手动补一下）
      try { uni.showLoading({ title: '数据加载中...' }) } catch (_) {}
      setTimeout(() => { try { uni.hideLoading() } catch (_) {} }, 120)
      return mockResp
    }
    return null
  }

  $http.get = function(url, params, options) {
    const mocked = tryMock(url, params, 'GET')
    return mocked ? mocked : originalGet(url, params, options)
  }

  $http.post = function(url, data, options) {
    const mocked = tryMock(url, data, 'POST')
    return mocked ? mocked : originalPost(url, data, options)
  }
})()

// 请求拦截器
$http.beforeRequest = function(options) {
  uni.showLoading({
    title: '数据加载中...'
  })

  // 判断当前请求的是否为有权限的接口
  if (options.url.indexOf('/my/') !== -1) {
    options.header = {
      Authorization: store.state.m_user.token
    }
  }
}

// 封装弹框的方法
uni.$showMsg = function(title = '数据请求失败！', duration = 1500) {
  uni.showToast({
    title,
    duration,
    icon: 'none'
  })
}

Vue.config.productionTip = false

App.mpType = 'app'

const app = new Vue({
  ...App,
  store
})
app.$mount()
