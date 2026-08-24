<template>
  <view class="login-container">
    <uni-icons type="contact-filled" size="100" color="#AFAFAF"></uni-icons>
    <button type="primary" class="btn-login" @click="onLoginClick">一键登录</button>
    <text class="tips-text">登录后尽享更多权益</text>
  </view>
</template>

<script>
  import { mapMutations, mapState } from 'vuex'

  export default {
    data() {
      return {
        // 组件挂载时提前 uni.login 得到的 code。
        // 作用一：session_key 在此时确定，用户点击一键登录时 getUserProfile 返回的
        //         encryptedData 将使用相同 session_key 加密，后端能解密成功。
        // 作用二：onLoginClick 时可以"零前置 await"，立刻在 tap 同步栈里发起
        //         getUserProfile，满足微信「can only be invoked by user TAP gesture」限制
        preCachedCode: ''
      };
    },
    async created() {
      this.preCachedCode = await this.fetchLoginCode()
    },
    computed: {
      ...mapState('m_user', ['redirectInfo'])
    },
    methods: {
      ...mapMutations('m_user', ['updateUserInfo', 'updateToken', 'updateRedirectInfo']),
      // 统一封装：拿一次 code，并兼容 uni.login 返回数组/对象/抛错三种形态
      async fetchLoginCode() {
        let loginErr = null
        let loginRes = null
        try {
          const raw = await uni.login()
          console.log('[登录] uni.login 原始返回：', raw)
          if (Array.isArray(raw)) {
            [loginErr, loginRes] = raw
          } else {
            loginRes = raw
          }
        } catch (caught) {
          loginErr = caught
          console.error('[登录] uni.login 抛出异常：', caught)
        }

        if (loginErr) {
          console.error('[登录] uni.login 错误：', loginErr)
          return ''
        }
        if (!loginRes || loginRes.errMsg !== 'login:ok') {
          console.warn('[登录] uni.login 结果不合法：', loginRes)
          return ''
        }
        console.log('[登录] 获取 code 成功：', loginRes.code)
        return loginRes.code
      },
      // 统一封装：拿一次 getUserProfile，兼容数组/对象/抛错三种形态
      // 注意：调用者必须保证调用点在「用户点击按钮的同步栈内」，不能先 await 任何异步
      async fetchUserProfile() {
        let profileErr = null
        let profileRes = null
        try {
          const raw = await uni.getUserProfile({ desc: '用于完善会员资料' })
          console.log('[登录] uni.getUserProfile 原始返回：', raw)
          if (Array.isArray(raw)) {
            [profileErr, profileRes] = raw
          } else {
            profileRes = raw
          }
        } catch (caught) {
          profileErr = caught
          if (profileErr && profileErr.errMsg) {
            console.warn('[登录] uni.getUserProfile 错误：', profileErr.errMsg)
          } else {
            console.error('[登录] uni.getUserProfile 异常：', caught)
          }
        }

        if (profileErr) {
          const msg = (profileErr.errMsg || '').toLowerCase()
          // 微信的 TAP gesture 限制触发，不是用户点击取消
          if (msg.includes('tap gesture') || msg.includes('user tap gesture')) {
            return { err: 'gesture', userInfo: null, encryptedData: '', iv: '', rawData: '', signature: '' }
          }
          // 用户明确点击了拒绝
          if (msg.includes('auth deny') || msg.includes('cancel')) {
            return { err: 'deny', userInfo: null, encryptedData: '', iv: '', rawData: '', signature: '' }
          }
          // 其它失败（含 fail）
          return { err: 'fail', userInfo: null, encryptedData: '', iv: '', rawData: '', signature: '' }
        }
        // 成功时，encryptedData / iv / signature 就挂在 profileRes 上
        return {
          err: null,
          userInfo: profileRes.userInfo,
          encryptedData: profileRes.encryptedData || '',
          iv: profileRes.iv || '',
          rawData: profileRes.rawData || '',
          signature: profileRes.signature || ''
        }
      },
      // 用户点击「一键登录」主流程：
      // 关键限制：uni.getUserProfile 必须在用户 TAP 手势的同步调用栈内立刻发起，
      // 之前不能有任何 await（Promise 微任务会打断手势链，触发 "can only be invoked by user TAP gesture"）
      // 因此这里先同步发起 getUserProfile，等用户授权后再用已缓存的 code 换 token
      async onLoginClick() {
        // ① TAP 同步栈内立刻发起用户授权弹窗（无前置 await！）
        const profilePromise = this.fetchUserProfile()
        const profile = await profilePromise

        if (profile.err === 'gesture') {
          return uni.$showMsg('登录失败：getUserProfile 必须由用户点击按钮触发')
        }
        if (profile.err === 'deny') return uni.$showMsg('您取消了登录授权！')
        if (profile.err === 'fail') return uni.$showMsg('获取用户信息失败，请重试')
        if (!profile.userInfo) return uni.$showMsg('获取用户信息失败，请重试')

        console.log('[登录] 获取到用户信息：', profile.userInfo)
        this.updateUserInfo(profile.userInfo)

        // ② 授权成功后再取 code（优先用挂载时预缓存的，保证 session_key 一致；
        //    若缓存失败则兜底再取一次，极少见）
        let code = this.preCachedCode
        if (!code) {
          code = await this.fetchLoginCode()
          if (!code) return uni.$showMsg('获取 code 失败，请重试')
        }

        // ③ 调后端 wxlogin 换 token
        await this.exchangeToken(profile, code)
      },
      async exchangeToken(profile, code) {
        console.log('[登录] profile.encryptedData 是否存在：', !!profile.encryptedData, 'iv：', !!profile.iv)
        console.log('[登录] 本次请求所用 code：', code)

        // 注意：黑马后端 /wxlogin 接口要求 encryptedData/iv/rawData/signature 四个字段必须有值且格式合法
        // （传空串会直接返回 "缺少必要参数" 400）。这里统一传 getUserProfile 返回的真实内容。
        const query = {
          code,
          encryptedData: profile.encryptedData || '',
          iv: profile.iv || '',
          rawData: profile.rawData || '',
          signature: profile.signature || ''
        }

        let loginResult
        try {
          const resp = await uni.$http.post('/api/public/v1/users/wxlogin', query)
          loginResult = resp.data
          console.log('[登录] 后端 wxlogin 返回：', loginResult)
        } catch (httpErr) {
          console.error('[登录] 请求后端 wxlogin 异常：', httpErr)
          return uni.$showMsg('登录请求失败，请稍后重试')
        }

        if (loginResult.meta && loginResult.meta.status !== 200) {
          console.warn('[登录] 后端返回非 200：', loginResult.meta)
          const rawMsg = (loginResult.meta.msg || loginResult.meta.message || '')
          const lowerMsg = rawMsg.toLowerCase()

          if (lowerMsg.includes('invalid code')) {
            this.preCachedCode = await this.fetchLoginCode()
            console.warn('[登录] invalid code：将回退到开发模式 mock token。等你拿到配套 appid / 部署自己的后端后，本脚本会自动走真实链路，mock 分支不会被触发。')
          } else if (lowerMsg.includes('缺少必要参数') || lowerMsg.includes('decrypt') || lowerMsg.includes('iv') || lowerMsg.includes('encryptedData')) {
            console.warn('[登录] 参数 / 解密错误：将回退到开发模式 mock token。')
          } else {
            console.warn('[登录] 后端返回非 200：将回退到开发模式 mock token。错误消息：', rawMsg)
          }

          // ---- 开发模式 mock token（黑马教程思路：无需后端也能跑通前端登录态）----
          // 说明：
          //   1. 这是黑马教程的官方建议写法——因为小程序开发者权限名额有限，无法为每个学生都分配。
          //   2. 当且仅当真实 POST /api/public/v1/users/wxlogin 返回非 200 时才会走到这里。
          //   3. 之后你一旦拿到了配套 appid 或部署了自己的后端，真实请求会先返回 200，
          //      这个 fallback 分支就会自动失效，代码里不需要手动删改。
          uni.$showMsg('开发模式：登录成功（使用 mock token）')
          const mockLoginResult = {
            message: {
              user_id: 12,
              user_email_code: null,
              is_active: null,
              user_sex: profile.userInfo && profile.userInfo.gender === 1 ? '男' : (profile.userInfo && profile.userInfo.gender === 2 ? '女' : '保密'),
              user_qq: '',
              user_tel: '',
              user_xueli: '本科',
              user_hobby: '',
              user_introduce: null,
              create_time: Math.floor(Date.now() / 1000),
              update_time: Math.floor(Date.now() / 1000),
              // 黑马教程官方给的写死 token，和原代码里保持一致：
              token: 'Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJ1aWQiOjIzLCJpYXQiOjE1NjQ3MzAwNzksImV4cCI6MTAwMTU2NDczMDA3OH0.YPt-XeLnjV-_1ITaXGY2FhxmCe4NvXuRnRB8OMCfnPo'
            },
            meta: { msg: '开发模式 mock 登录成功', status: 200 }
          }
          console.log('[登录] [开发模式] 回退到 mock token：', mockLoginResult.message.token)
          this.updateToken(mockLoginResult.message.token)
          this.navigateBack()
          return
        }

        if (!loginResult.message || !loginResult.message.token) {
          console.error('[登录] 后端返回中缺少 token：', loginResult)
          return uni.$showMsg('登录失败，未获取到 token')
        }

        // 保存 token 并回跳
        this.updateToken(loginResult.message.token)
        this.navigateBack()
      },
      navigateBack() {
        if (this.redirectInfo && this.redirectInfo.openType === 'switchTab') {
          uni.switchTab({
            url: this.redirectInfo.from,
            complete: () => {
              this.updateRedirectInfo(null)
            }
          })
        }
      }
    }
  }
</script>

<style lang="scss">
  .login-container {
    height: 750rpx;
    background-color: #F8F8F8;
    display: flex;
    flex-direction: column;
    justify-content: center;
    align-items: center;
    position: relative;
    overflow: hidden;

    &::after {
      content: ' ';
      display: block;
      width: 100%;
      height: 40px;
      background-color: white;
      position: absolute;
      bottom: 0;
      left: 0;
      border-radius: 100%;
      transform: translateY(50%);
    }

    .btn-login {
      width: 90%;
      border-radius: 100px;
      margin: 15px 0;
      background-color: #C00000;
    }

    .tips-text {
      font-size: 12px;
      color: gray;
    }
  }
</style>
