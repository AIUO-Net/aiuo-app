export const zh = {
  back: "返回", next: "下一张", cancel: "取消", save: "保存", done: "完成", close: "关闭", retry: "重试", remove: "移除", copy: "拷贝", copied: "已拷贝", more: "更多",
  settings: "设置", loading: "正在载入",
  // Home
  phone: "本机", everything: "全部会话", addMachine: "添加电脑", waiting: "等你处理", search: "搜索会话", searchIn: "在 {name} 里搜索", noMatches: "没有匹配的结果", noSessions: "还没有会话",
  untitled: "未命名", temporary: "临时会话", temporaryNote: "不属于任何项目", running: "运行中", pinned: "已置顶",
  machineConnecting: "正在连接", machineOffline: "连不上", machineRefused: "需重新配对", machineIdentity: "身份不符", machineOutdated: "版本不兼容",
  waitTool: "待批准", waitQuestion: "待回答", waitPlan: "计划待批准", waitConfirm: "结果待确认",
  startTitle: "连接你的电脑", startBody: "在电脑的 PI-Desktop 里依次点开图中三处，再用手机扫描二维码。", scan: "扫描二维码", phoneOnly: "只在手机上使用模型",
  composeOn: "交给 {name} 做什么？", composeAny: "开始新会话",
  // New conversation
  newTitle: "新会话", model: "模型", noModels: "先添加一个模型服务", addProvider: "添加模型服务",
  taskHint: "描述一个任务", taskIn: "在 {name} 里做什么？", askHint: "问点什么", searchProjects: "搜索项目",
  // Conversation
  message: "发消息", followUp: "补充说明", send: "发送", stop: "停止", queued: "排队中", cancelQueued: "取消排队",
  notSent: "未发送", working: "正在处理", thinkingLabel: "思考过程", steps: "{count} 步", stepsFailed: "{count} 步失败", stepFailed: "失败", older: "更早的消息", latest: "回到最新",
  imagePreview: "图片", imageUnavailable: "无法加载图片", compacted: "已压缩上下文", hostedSearch: "联网搜索",
  toolBlock_command: "命令", toolBlock_stdout: "输出", toolBlock_stderr: "错误输出", toolBlock_diff: "变更对比", toolBlock_content: "文件内容", toolBlock_written: "写入内容", toolBlock_files: "文件列表", toolBlock_matches: "匹配结果", toolBlock_details: "详情", toolBlock_input: "参数", toolBlock_output: "结果", toolBlock_error: "错误", toolBlock_notice: "提示",
  chipMatches: "{count} 处匹配", chipFiles: "{count} 个文件", chipLines: "{count} 行", chipTruncated: "已截断", moreHidden: "还有 {count} 项未展开", tokensUsed: "{count} tokens",
  offlineNotice: "{name} 连不上，正在重试", offlineHint: "请确认电脑已开启、与手机在同一网络，并在系统设置中允许网络与本地网络权限。", connectingNotice: "正在连接 {name}", refusedNotice: "{name} 不再接受这台手机", identityNotice: "这个地址上的设备无法证明自己是 {name}，已停止连接", outdatedNotice: "请更新 App 和 {name} 上的 PI-Desktop", pairAgain: "重新配对",
  readOnly: "由其他程序写入，只能查看", archivedNotice: "已归档", archivedProject: "所属项目已归档，请在电脑上恢复", restore: "恢复", gone: "这个会话已被删除",
  needApprover: "这台手机没有审批权限，请在电脑上处理", rename: "重命名", pin: "置顶", unpin: "取消置顶", archive: "归档", deleteChat: "删除会话", deleteIt: "删除", deleteChatConfirm: "删除后无法恢复。",
  defaultModel: "默认模型", searchModels: "搜索模型", thinking: "推理等级", reasoningShort: "推理",
  thinking_omit: "omit", thinking_off: "off", thinking_minimal: "minimal", thinking_low: "low", thinking_medium: "medium", thinking_high: "high", thinking_xhigh: "xhigh", thinking_max: "max",
  stopped: "已停止", cutOff: "已达到模型的长度上限",
  // What tools do: as a step, then as a request
  tool_run: "运行", tool_read: "读取", tool_edit: "修改", tool_write: "写入", tool_search: "搜索", tool_find: "查找文件", tool_web: "访问网页", tool_agent: "子任务", tool_ask: "提问", tool_plan: "计划",
  request_run: "运行这条命令？", request_read: "读取这个文件？", request_edit: "修改这个文件？", request_write: "写入这个文件？", request_search: "执行这次搜索？", request_find: "查找这些文件？", request_web: "访问这个网址？", request_agent: "启动这个子任务？", request_ask: "向你提问？", request_plan: "更新计划？", request_other: "使用 {name}？",
  // Decisions
  byAgent: "由 {name} 发起", riskHigh: "高风险", outsideProject: "会访问项目文件夹以外的位置", moreWaiting: "还有 {count} 项", deny: "拒绝", allowOnce: "允许一次", removed: "删除", added: "新增",
  ownAnswer: "其他回答", skip: "跳过", submit: "提交", questionTitle: "需要你回答", afterApproval: "批准后",
  mode_ask: "每次询问", "mode_accept-edits": "自动接受编辑", mode_auto: "自动执行", reject: "退回", approve: "批准", note: "补充说明", decidedElsewhere: "已在其他设备处理",
  arg_command: "命令", arg_path: "文件", arg_file_path: "文件", arg_content: "内容", arg_url: "网址", arg_pattern: "匹配", arg_query: "搜索",
  arg_oldText: "原内容", arg_old_string: "原内容", arg_newText: "新内容", arg_new_string: "新内容",
  // Pairing. The `guide` words are the ones PI-Desktop shows.
  scanHint: "对准电脑上的二维码", pairPath: "在电脑的 PI-Desktop 打开：设置 › 系统 › 局域网 WebUI › 添加设备 › 手机 App", guideSystem: "系统", guideLan: "局域网 WebUI", guideAdd: "添加设备", guideBrowser: "浏览器", guideApp: "手机 App",
  pasteCode: "粘贴配对码", notACode: "这不是 PI-Desktop 的配对码", cameraDenied: "没有相机权限", openSystemSettings: "去系统设置开启", systemSettings: "系统设置", allowCamera: "允许使用相机",
  connect: "连接", confirmTitle: "连接这台电脑？", confirmBody: "只连接你自己的电脑。连接后，这台手机可以查看和操作它的会话。", pairing: "正在配对", pairExpired: "配对码已过期，请在电脑上重新生成", pairRefused: "配对码已失效，请在电脑上重新生成",
  pairUnreachable: "连不上 {address}", pairNetworkHint: "请确认手机和电脑在同一网络，并在系统设置中允许网络与本地网络权限。", pairFailed: "配对没有成功，请重试", nameMachine: "这是哪台电脑？", machineName: "名称",
  kind_laptop: "笔记本", kind_desktop: "台式机", kind_mini: "迷你主机", kind_server: "服务器",
  // Machine
  access: "这台手机的权限", access_view: "只看", access_operate: "操作", access_approve: "操作和审批", access_full: "完全控制", address: "地址", version: "PI-Desktop 版本", online: "已连接",
  removeMachine: "移除这台电脑", removeMachineBody: "再次使用需要重新配对。电脑上的会话不受影响。", removeOffline: "现在连不上这台电脑，移除后请在它的设备列表里也删除这台手机。",
  addressInvalid: "地址格式不对", changeAddress: "修改地址",
  // Settings
  machines: "电脑", providers: "模型服务", appearance: "外观", look_system: "跟随系统", look_light: "浅色", look_dark: "深色", modelCount: "{count} 个模型",
  customService: "自定义", customNote: "任何兼容 OpenAI 或 Anthropic 接口的服务", serviceName: "名称", baseUrl: "接口地址", protocol: "接口类型", protocol_openai: "OpenAI 兼容", protocol_anthropic: "Anthropic",
  apiKey: "API Key", keySaved: "已保存，留空则不修改", fetchModels: "获取模型列表", chosenModels: "已选 {count} 个模型", addModelId: "手动添加模型 ID", removeProvider: "移除这个服务", removeProviderBody: "API Key 会从手机上删除，已有会话会保留。",
  urlFormat: "请输入以 http:// 或 https:// 开头的地址", urlInsecure: "公网地址必须使用 https://，否则 API Key 会明文传输", noModelsFound: "这个服务没有返回模型，可以手动添加",
  // Errors
  err_NETWORK: "网络不通", networkHint: "请检查网络连接，并在系统设置中允许 AIUO 使用网络。", err_KEY_REJECTED: "API Key 无效或没有权限", err_NOT_FOUND: "接口地址或模型不存在", err_LIMITED: "额度不足或请求太频繁", err_SERVICE_DOWN: "模型服务暂时不可用", err_REQUEST_REJECTED: "请求被拒绝", err_NO_MODEL: "这个会话使用的模型服务已移除，请重新选择模型",
  err_offline: "电脑没有连接", err_GONE: "已不存在，可能在电脑上删除了", err_FORBIDDEN: "这台手机没有这项权限", err_ARCHIVED: "会话或项目已归档", err_MODEL_NOT_CONFIGURED: "请先在电脑上配置模型", err_MODEL_BUSY: "当前步骤结束后可更换", err_CONFLICT: "内容已变化，请重试", err_READ_ONLY: "这个会话只能查看", err_FAILED: "没有成功，请重试",
};
export type Copy = typeof zh;
