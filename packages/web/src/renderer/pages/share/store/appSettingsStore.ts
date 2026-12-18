import { defineStore } from 'pinia'
import { ref, computed } from 'vue'
import defaultLogoImg from '@/assets/imgs/logo.png'

const appSettingsCacheKey = {
  appTitle: 'apikeel/appSettings/appTitle',
  appLogo: 'apikeel/appSettings/appLogo',
}
const getAppTitle = () => localStorage.getItem(appSettingsCacheKey.appTitle) || 'ApiKeel'
const getAppLogo = () => localStorage.getItem(appSettingsCacheKey.appLogo) || ''

export const useShareAppSettings = defineStore('shareAppSettings', () => {
  const appTitle = ref(getAppTitle())
  const _appLogo = ref(getAppLogo())
  const appLogo = computed(() => _appLogo.value || defaultLogoImg)
  return {
    appTitle,
    appLogo,
  }
})
