<template>
  <view>
    <!-- 选择收货地址的盒子 -->
    <view class="address-choose-box" v-if="JSON.stringify(address) === '{}'">
      <button type="primary" size="mini" class="btnChooseAddress" @click="chooseAddress">请选择收货地址+</button>
    </view>

    <!-- 渲染收货信息的盒子 -->
    <view class="address-info-box" v-else @click="chooseAddress">
      <view class="row1">
        <view class="row1-left">
          <view class="username">收货人：{{address.userName}}</view>
        </view>
        <view class="row1-right">
          <view class="phone">电话：{{address.telNumber}}</view>
          <uni-icons type="arrowright" size="16"></uni-icons>
        </view>
      </view>
      <view class="row2">
        <view class="row2-left">收货地址：</view>
        <view class="row2-right">{{addstr}}</view>
      </view>
    </view>

    <!-- 底部的边框线 -->
    <image src="/static/cart_border@2x.png" class="address-border"></image>
  </view>
</template>

<script>
  import { mapState, mapMutations, mapGetters } from 'vuex'

  export default {
    data() {
      return {
        // address: {}
      };
    },
    methods: {
      ...mapMutations('m_user', ['updateAddress']),
async chooseAddress() {
  console.log('1. chooseAddress 被触发了')
  try {
    console.log('2. 即将调用 uni.chooseAddress')
    const res = await uni.chooseAddress()
    console.log('3. 原始返回：', res)
    console.log('3.1 JSON 字符串：', JSON.stringify(res)) // 打印完整内容，方便调试

    // 兼容多种返回格式
    let addressData = null
    if (Array.isArray(res)) {
      if (res.length === 1) {
        addressData = res[0]   // 数组内只有一个对象，直接取第一个
      } else if (res.length >= 2) {
        addressData = res[1]   // 数组格式 [err, data] 取第二个
      }
    } else {
      addressData = res        // 直接返回对象
    }

    console.log('3.2 提取后的地址数据：', addressData)

    if (addressData && addressData.userName) {
      console.log('4. 检测到有效地址数据，更新')
      this.updateAddress(addressData)
      console.log('5. 已更新 address：', this.address)
      uni.showToast({ title: '地址已选择', icon: 'success' })
    } else {
      console.log('6. 未获取到有效地址，addressData：', addressData)
      uni.showToast({ title: '未获取到地址，请重试', icon: 'none' })
    }
  } catch (err) {
    console.log('7. 调用失败，错误信息：', err)
    uni.showToast({ title: '获取地址失败：' + (err.errMsg || '未知错误'), icon: 'none' })
  }
},
      // 让用户重新授权
      async reAuth() {
        const [err2, confirmResult] = await uni.showModal({
          content: '检测到您没打开地址权限，是否去设置打开？',
          confirmText: '确认',
          cancelText: '取消'
        })
        if (err2) return
        if (confirmResult.cancel) return uni.$showMsg('您取消了地址授权！')
        if (confirmResult.confirm) {
          const [settingErr, settingResult] = await uni.openSetting().catch(err => err)
          if (settingErr) return
          if (!settingResult.authSetting['scope.address']) {
            return uni.$showMsg('您取消了授权！')
          }
          uni.$showMsg('授权成功！请重新选择地址')
          this.chooseAddress()
        }
      }
    }, // ← 这里补上闭合花括号和逗号
    computed: {
      ...mapState('m_user', ['address']),
      ...mapGetters('m_user', ['addstr'])
    }
  }
</script>

<style lang="scss">
  .address-border {
    display: block;
    width: 100%;
    height: 5px;
  }

  .address-choose-box {
    height: 90px;
    display: flex;
    justify-content: center;
    align-items: center;
  }

  .address-info-box {
    font-size: 12px;
    height: 90px;
    display: flex;
    flex-direction: column;
    justify-content: center;
    padding: 0 5px;

    .row1 {
      display: flex;
      justify-content: space-between;

      .row1-right {
        display: flex;
        justify-content: space-between;
        align-items: center;
      }
    }

    .row2 {
      display: flex;
      align-items: center;
      margin-top: 10px;

      .row2-left {
        white-space: nowrap;
      }
    }
  }
</style>
