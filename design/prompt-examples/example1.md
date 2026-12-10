在Build Dev Container Action中:

1. Target codeC 新增4个选项none|node|golang1.20|python3.13+golang1.20
2. 新增参数golang_mods: 参考PIP packages参数，用$分隔多个require, 自动解析出来。类似地，提前在镜像中执行`go mode get cache`，然后在镜像内就可以直接使用了
3. 修改Makefile，新增一个特殊的子命令：当Enable FE framework选择了Num以外的参数，也就是选择了vue|react某个框架时，支持内联构建。期望效果：

```
不要手写单文件。开发期用 React + dnd-kit + shadcn/ui 正常拆组件，发布用 esbuild/vite 把 JS、CSS、图标全部内联成一个  prompt-manager.html （无 CDN、无网络依赖）。这样既保住单文件双击即用的体验，又不让 AI 在"一个几千行的 html"里改代码。
```

4. app_port参数去掉，默认带上3000:3000的端口设置。
5. selinux_relabel不需要单独作为一个参数给用户设置，只需要在产物的Docker Compose YML file中添加相关注释即可。如果出问题了，用户读取Compose file的注释时，也能手动加上这个`:z`
6. 有几个参数，我不知道它是什么作用的，请解释一下：app_source_dir,env_file,npm_packages_dir

---

1. app_source_dir,env_file,npm_packages_dir 这3个参数告诉我实际应用场景。因为我好像从来没有用过它们或修改过它们，也不太理解它们在实际中有什么作用，是不是能去掉，或者内化为默认设置
